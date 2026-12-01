// Kerpa auth backend.
//
// Wraps `better-auth` so a Kerpa project gets real sign-in, sign-up, sessions
// and (optionally) social providers without hand-rolling an auth use case.
// The adapter is pluggable: pass a better-auth adapter (D1, drizzle, kysely,
// …) for production, or omit it to get an in-memory store for development.

import { betterAuth } from "better-auth/minimal";
import { memoryAdapter } from "better-auth/adapters/memory";
import { RpcTarget } from "capnweb";

import { ProblemFactory, Results, type Result } from "@kerpa/backend";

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
}

export interface KerpaDirectory {
  users: Array<{ id: string; name: string; email: string; roleId: string; storeId: string; active: boolean; pin: string }>;
  roles: Array<{ id: string; name: string; rank: number }>;
  stores: Array<{ id: string; name: string; type: string; currency: string }>;
  permissions: Array<{ roleId: string; action: string }>;
}

export type AuthInstance = ReturnType<typeof betterAuth>;

export { d1Adapter, memoryAdapter, drizzleAdapter } from "./adapters.js";

export class AuthRpc extends RpcTarget {
  readonly #auth: AuthInstance;

  constructor(auth: AuthInstance) {
    super();
    this.#auth = auth;
  }

  async signUp(input: { email: string; password: string; name: string }): Promise<Result<KerpaSession>> {
    try {
      const result = await this.#auth.api.signUpEmail({ body: { email: input.email, password: input.password, name: input.name } });
      if (!result?.user || !result?.session) {
        return Results.fail(ProblemFactory.standard.problem("UNAUTHORIZED_ERROR", "Sign up failed."));
      }
      return Results.ok(toSession(result.user, result.session));
    } catch (error) {
      return Results.fail(ProblemFactory.standard.problem("UNAUTHORIZED_ERROR", errorMessage(error)));
    }
  }

  async signIn(input: { email: string; password: string }): Promise<Result<KerpaSession>> {
    try {
      const result = await this.#auth.api.signInEmail({ body: { email: input.email, password: input.password } });
      if (!result?.user || !result?.session) {
        return Results.fail(ProblemFactory.standard.problem("UNAUTHORIZED_ERROR", "Invalid credentials."));
      }
      return Results.ok(toSession(result.user, result.session));
    } catch (error) {
      return Results.fail(ProblemFactory.standard.problem("UNAUTHORIZED_ERROR", errorMessage(error)));
    }
  }

  async signOut(input: { token: string }): Promise<Result<{ ok: boolean }>> {
    try {
      await this.#auth.api.signOut({ headers: { authorization: `Bearer ${input.token}` } });
      return Results.ok({ ok: true });
    } catch (error) {
      return Results.fail(ProblemFactory.standard.problem("UNAUTHORIZED_ERROR", errorMessage(error)));
    }
  }

  async session(input: { token: string }): Promise<Result<KerpaSession | null>> {
    try {
      const result = await this.#auth.api.getSession({ headers: { authorization: `Bearer ${input.token}` } });
      if (!result?.user || !result?.session) return Results.ok(null);
      return Results.ok(toSession(result.user, result.session));
    } catch (error) {
      return Results.fail(ProblemFactory.standard.problem("UNAUTHORIZED_ERROR", errorMessage(error)));
    }
  }

  directory(): Promise<Result<KerpaDirectory>> {
    return Promise.resolve(
      Results.ok({ users: [], roles: [], stores: [], permissions: [] }),
    );
  }
}

export function createAuth(options: KerpaAuthOptions = {}) {
  const adapter =
    (options.database as ((o: unknown) => unknown) | undefined) ??
    memoryAdapter({});

  const auth = betterAuth({
    secret: options.secret ?? "kerpa-dev-secret-change-me",
    baseURL: options.baseURL,
    trustedOrigins: options.trustedOrigins,
    database: adapter as never,
    emailAndPassword: { enabled: true },
    plugins: (options.plugins ?? []) as never,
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

function toSession(user: { id: string; name?: string | null; email?: string | null }, session: { token: string; createdAt?: Date; expiresAt?: Date }): KerpaSession {
  return {
    userId: user.id,
    token: session.token,
    name: user.name ?? user.email ?? user.id,
    email: user.email ?? "",
    issuedAt: (session.createdAt ?? new Date()).getTime(),
    expiresAt: (session.expiresAt ?? new Date(Date.now() + 1000 * 60 * 60 * 24 * 7)).getTime(),
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
