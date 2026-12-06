// Kerpa auth backend.
//
// Wraps `better-auth` so a Kerpa project gets real sign-in, sign-up, sessions
// and (optionally) social providers without hand-rolling an auth use case.
// The adapter is pluggable: pass a better-auth adapter (D1, drizzle, kysely,
// …) for production, or omit it to get an in-memory store for development.
//
// On top of email/password, this module ships the directory + PIN flow a POS
// needs: a store-scoped user list, hashed PINs, short-lived PIN sessions and a
// failure limiter. The directory is read through a `DirectorySource`, so the
// application keeps ownership of its user, role and store tables.

import { betterAuth } from "better-auth/minimal";
import { memoryAdapter } from "better-auth/adapters/memory";
import { bearer } from "better-auth/plugins";
import { RpcTarget } from "capnweb";

import { ProblemFactory, Results, type Database, type Result } from "@kerpa/backend";

import {
  MemoryDirectory,
  publicDirectory,
  SqlDirectory,
  type DirectorySource,
  type PublicDirectory,
  type PublicDirectoryUser,
  type SqlDirectoryOptions,
} from "./Directory.js";
import { Pin, PinAttempts, type PinAttemptsOptions, type PinOptions } from "./Pin.js";
import { PinSessions, type PinSession, type PinSessionStore } from "./PinSessions.js";

export interface KerpaAuthOptions {
  secret?: string;
  baseURL?: string;
  database?: unknown;
  plugins?: unknown[];
  /** Origins allowed to make state-changing requests (CSRF protection). */
  trustedOrigins?: string[];
}

export interface KerpaSession {
  userId: string;
  token: string;
  name: string;
  email: string;
  issuedAt: number;
  expiresAt: number;
  /** Present for PIN sessions: the store the session is scoped to. */
  storeId?: string;
  /** Present for PIN sessions: the user's role. */
  roleId?: string;
}

export interface KerpaDirectory {
  users: PublicDirectoryUser[];
  roles: PublicDirectory["roles"];
  stores: PublicDirectory["stores"];
  permissions: PublicDirectory["permissions"];
}

export interface AuthRpcOptions {
  /** Where users, roles, stores and permissions are read from. */
  directory?: DirectorySource;
  /** PIN session storage. Defaults to an in-memory store. */
  pinSessions?: PinSessionStore;
  /** PIN shape and hashing cost. */
  pin?: PinOptions;
  /** Brute-force protection for PIN sign-in. */
  attempts?: PinAttemptsOptions;
  /** PIN session lifetime. Defaults to 12 hours. */
  pinSessionTtlMs?: number;
  now?: () => number;
}

/**
 * The concrete better-auth instance.
 *
 * `betterAuth` is generic over its options, so `ReturnType<typeof betterAuth>`
 * is the wrong type: it collapses to `Auth<BetterAuthOptions>` and rejects the
 * more specific instance `createAuth` actually builds. `any` here only widens
 * the options parameter; the API surface stays typed by better-auth.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AuthInstance = ReturnType<typeof betterAuth<any>>;

interface AuthUser {
  id: string;
  name?: string | null;
  email?: string | null;
}

interface AuthSession {
  token: string;
  createdAt?: Date;
  expiresAt?: Date;
}

interface AuthResult {
  token?: string | null;
  user?: AuthUser | null;
  session?: AuthSession | null;
}

export { d1Adapter, memoryAdapter, drizzleAdapter } from "./adapters.js";
export {
  emptyDirectory,
  MemoryDirectory,
  publicDirectory,
  SqlDirectory,
  type DirectoryPermission,
  type DirectoryRole,
  type DirectorySnapshot,
  type DirectorySource,
  type DirectoryStore,
  type DirectoryUser,
  type PublicDirectory,
  type PublicDirectoryUser,
  type SqlDirectoryColumns,
  type SqlDirectoryOptions,
  type SqlDirectoryTables,
} from "./Directory.js";
export { Pin, PinAttempts, type PinAttemptsOptions, type PinOptions } from "./Pin.js";
export {
  PinSessions,
  type PinSession,
  type PinSessionStore,
  type PinSessionsOptions,
} from "./PinSessions.js";

export class AuthRpc extends RpcTarget {
  readonly #auth: AuthInstance;
  readonly #directory: DirectorySource;
  readonly #pinSessions: PinSessionStore;
  readonly #pin: PinOptions;
  readonly #attempts: PinAttempts;
  readonly #ttlMs: number;

  constructor(auth: AuthInstance, options: AuthRpcOptions = {}) {
    super();
    this.#auth = auth;
    this.#directory = options.directory ?? new MemoryDirectory();
    this.#ttlMs = options.pinSessionTtlMs ?? 12 * 60 * 60 * 1000;
    this.#pinSessions =
      options.pinSessions ?? new PinSessions({ now: options.now, ttlMs: this.#ttlMs });
    this.#pin = options.pin ?? {};
    this.#attempts = new PinAttempts({ ...options.attempts, now: options.now });
  }

  async signUp(input: {
    email: string;
    password: string;
    name: string;
  }): Promise<Result<KerpaSession>> {
    try {
      const result = (await this.#auth.api.signUpEmail({
        body: { email: input.email, password: input.password, name: input.name },
      })) as AuthResult | null;
      if (!result?.user || !result.token) {
        return Results.fail(
          ProblemFactory.standard.problem("UNAUTHORIZED_ERROR", "Sign up failed."),
        );
      }
      return Results.ok(await this.#completeSession(result.user, result.token));
    } catch (error) {
      return Results.fail(
        ProblemFactory.standard.problem("UNAUTHORIZED_ERROR", errorMessage(error)),
      );
    }
  }

  async signIn(input: { email: string; password: string }): Promise<Result<KerpaSession>> {
    try {
      const result = (await this.#auth.api.signInEmail({
        body: { email: input.email, password: input.password },
      })) as AuthResult | null;
      if (!result?.user || !result.token) {
        return Results.fail(
          ProblemFactory.standard.problem("UNAUTHORIZED_ERROR", "Invalid credentials."),
        );
      }
      return Results.ok(await this.#completeSession(result.user, result.token));
    } catch (error) {
      return Results.fail(
        ProblemFactory.standard.problem("UNAUTHORIZED_ERROR", errorMessage(error)),
      );
    }
  }

  /**
   * Sign in with a store, an optional user and a PIN.
   *
   * When `userId` is omitted, every active user with a PIN in the store is
   * checked. That is the till flow: the cashier types a PIN and the directory
   * decides who it belongs to. Failures are deliberately indistinguishable.
   */
  async signInWithPin(input: {
    storeId: string;
    pin: string;
    userId?: string;
  }): Promise<Result<KerpaSession>> {
    const storeId = typeof input.storeId === "string" ? input.storeId.trim() : "";
    if (storeId === "") {
      return Results.fail(
        ProblemFactory.standard.problem("VALIDATION_ERROR", "A store is required."),
      );
    }

    const checked = Pin.check(input.pin, this.#pin);
    if (!checked.ok) return checked;

    const key = `${storeId}:${input.userId ?? "*"}`;
    if (this.#attempts.locked(key)) {
      return Results.fail(
        ProblemFactory.standard.problem(
          "UNAUTHORIZED_ERROR",
          "Too many PIN attempts. Try again later.",
        ),
      );
    }

    const loaded = await this.#directory.load();
    if (!loaded.ok) return loaded;

    const store = loaded.value.stores.find((entry) => entry.id === storeId);
    if (store === undefined) {
      this.#attempts.fail(key);
      return invalidPin();
    }

    const candidates = loaded.value.users.filter(
      (user) =>
        user.active &&
        user.storeId === storeId &&
        Pin.hashed(user.pinHash) &&
        (input.userId === undefined || user.id === input.userId),
    );

    for (const user of candidates) {
      if (await Pin.verify(checked.value, user.pinHash)) {
        this.#attempts.clear(key);
        const session = this.#pinSessions.issue(user, this.#ttlMs);
        return Results.ok(toPinSession(session));
      }
    }

    this.#attempts.fail(key);
    return invalidPin();
  }

  async signOut(input: { token: string }): Promise<Result<{ ok: boolean }>> {
    if (this.#pinSessions.revoke(input.token)) {
      return Results.ok({ ok: true });
    }

    try {
      await this.#auth.api.signOut({ headers: { authorization: `Bearer ${input.token}` } });
      return Results.ok({ ok: true });
    } catch (error) {
      return Results.fail(
        ProblemFactory.standard.problem("UNAUTHORIZED_ERROR", errorMessage(error)),
      );
    }
  }

  async session(input: { token: string }): Promise<Result<KerpaSession | null>> {
    const pin = this.#pinSessions.get(input.token);
    if (pin !== null) return Results.ok(toPinSession(pin));

    try {
      const result = (await this.#auth.api.getSession({
        headers: { authorization: `Bearer ${input.token}` },
      })) as AuthResult | null;
      if (!result?.user || !result?.session) return Results.ok(null);
      return Results.ok(toSession(result.user, result.session));
    } catch (error) {
      return Results.fail(
        ProblemFactory.standard.problem("UNAUTHORIZED_ERROR", errorMessage(error)),
      );
    }
  }

  /** Users, roles, stores and permissions. PIN hashes never leave the server. */
  async directory(): Promise<Result<KerpaDirectory>> {
    const loaded = await this.#directory.load();
    if (!loaded.ok) return loaded;
    return Results.ok(publicDirectory(loaded.value));
  }

  /**
   * Build the public session for a token better-auth just issued.
   *
   * better-auth returns the token but not the session row, so ask it for the
   * full session. If that lookup is unavailable, fall back to a session with
   * the provider's default lifetime rather than failing a valid sign-in.
   */
  async #completeSession(user: AuthUser, token: string): Promise<KerpaSession> {
    const result = (await this.#auth.api.getSession({
      headers: { authorization: `Bearer ${token}` },
    })) as AuthResult | null;
    if (result?.session) return toSession(result.user ?? user, result.session);
    const now = Date.now();
    return toSession(user, {
      token,
      createdAt: new Date(now),
      expiresAt: new Date(now + 1000 * 60 * 60 * 24 * 7),
    });
  }

  /** Resolve a session to the store scope a generated service should use. */
  async scope(input: { token: string }): Promise<Result<string | null>> {
    const session = await this.session(input);
    if (!session.ok) return session;
    return Results.ok(session.value?.storeId ?? null);
  }

}

export function createAuth(options: KerpaAuthOptions = {}) {
  // The memory adapter needs its tables to exist. An empty object makes
  // better-auth fail with "Model user not found in the DB", which is a poor
  // first-run experience for a development project.
  const adapter =
    (options.database as ((o: unknown) => unknown) | undefined) ??
    memoryAdapter({ user: [], session: [], account: [], verification: [] });

  const auth = betterAuth({
    secret: options.secret ?? "kerpa-dev-secret-change-me",
    baseURL: options.baseURL,
    trustedOrigins: options.trustedOrigins,
    database: adapter as never,
    emailAndPassword: { enabled: true },
    // The generated client is token-based, not cookie-based. The bearer plugin
    // makes `getSession` and `signOut` accept an Authorization header.
    plugins: [bearer(), ...(options.plugins ?? [])] as never,
    advanced: {
      // Cookies are httpOnly, SameSite=Lax and Secure (in production / over
      // HTTPS) by default in better-auth. Make it explicit so a misconfigured
      // deployment cannot silently downgrade to readable cookies.
      useSecureCookies:
        options.baseURL !== undefined ? options.baseURL.startsWith("https://") : undefined,
      disableCSRFCheck: false,
    },
  });

  return { auth, AuthRpc };
}

/**
 * A complete auth wiring for a SQL-backed project.
 *
 * ```ts
 * const auth = await createSqlAuth(db, { auth: { secret: env.AUTH_SECRET } });
 * const api = { auth: () => new auth.AuthRpc(auth.auth, { directory: auth.directory }) };
 * ```
 */
export function createSqlAuth(
  db: Database,
  options: {
    auth?: KerpaAuthOptions;
    directory?: SqlDirectoryOptions;
    rpc?: AuthRpcOptions;
  } = {},
) {
  const { auth } = createAuth(options.auth);
  const directory = new SqlDirectory(db, options.directory);
  return {
    auth,
    directory,
    createRpc: (overrides: AuthRpcOptions = {}) =>
      new AuthRpc(auth, { ...options.rpc, directory, ...overrides }),
  };
}

function toSession(
  user: { id: string; name?: string | null; email?: string | null },
  session: { token: string; createdAt?: Date; expiresAt?: Date },
): KerpaSession {
  return {
    userId: user.id,
    token: session.token,
    name: user.name ?? user.email ?? user.id,
    email: user.email ?? "",
    issuedAt: (session.createdAt ?? new Date()).getTime(),
    expiresAt: (session.expiresAt ?? new Date(Date.now() + 1000 * 60 * 60 * 24 * 7)).getTime(),
  };
}

function toPinSession(session: PinSession): KerpaSession {
  return {
    userId: session.userId,
    token: session.token,
    name: session.name,
    email: session.email,
    issuedAt: session.issuedAt,
    expiresAt: session.expiresAt,
    storeId: session.storeId,
    roleId: session.roleId,
  };
}

function invalidPin(): Result<never> {
  return Results.fail(
    ProblemFactory.standard.problem("UNAUTHORIZED_ERROR", "Invalid store or PIN."),
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
