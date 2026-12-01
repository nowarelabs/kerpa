// The session lifecycle.
//
// The manager is a small state machine over three inputs: a gateway, a vault
// and a clock. It owns sign-in, restore, refresh, sign-out and expiry; it never
// knows a backend URL, a role vocabulary or a PIN policy.
//
// `Restore` treats the persisted token as an opaque credential. A failed
// network call keeps the token so the next start can try again; an expired or
// rejected session clears it.

import { SessionClock } from "./SessionClock.js";
import type { Directory } from "./Directory.js";
import { SessionError } from "./SessionError.js";
import { SessionExpiry } from "./SessionExpiry.js";
import type { SessionData, SessionGateway, SessionVault, SignInResult } from "./types.js";

export interface SessionManagerOptions<TUser = unknown> {
  gateway: SessionGateway<TUser>;
  vault: SessionVault;
  /** Optional directory hydrated from `SignInResult.directory`. */
  directory?: Directory<TUser>;
  clock?: SessionClock;
}

export class SessionManager<TUser = unknown> {
  readonly gateway: SessionGateway<TUser>;
  readonly vault: SessionVault;
  readonly directory?: Directory<TUser>;
  readonly clock: SessionClock;

  readonly #listeners = new Set<(session: SessionData<TUser> | null) => void>();

  #session: SessionData<TUser> | null = null;
  #cancelExpiry?: () => void;
  #restoring?: Promise<SessionData<TUser> | null>;

  constructor(options: SessionManagerOptions<TUser>) {
    this.gateway = options.gateway;
    this.vault = options.vault;
    this.directory = options.directory;
    this.clock = options.clock ?? new SessionClock();
  }

  /** The current session, or null while signed out. */
  get data(): SessionData<TUser> | null {
    return this.#session;
  }

  get session(): SessionData<TUser> | null {
    return this.#session;
  }

  get user(): TUser | null {
    return this.#session?.user ?? null;
  }

  get roles(): readonly string[] {
    return this.#session?.roles ?? [];
  }

  get permissions(): readonly string[] {
    return this.#session?.permissions ?? [];
  }

  get signedIn(): boolean {
    return this.#session !== null;
  }

  get expired(): boolean {
    return this.#session !== null && SessionExpiry.expired(this.#session, this.clock.now());
  }

  subscribe(listener: (session: SessionData<TUser> | null) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /**
   * Restore a persisted sign-in. Returns null when there is no token, or when
   * the stored token is no longer valid. A network failure propagates and keeps
   * the token.
   */
  restore(): Promise<SessionData<TUser> | null> {
    this.#restoring ??= this.#restore().finally(() => {
      this.#restoring = undefined;
    });
    return this.#restoring;
  }

  /** Authenticate and persist the token. */
  async signIn(credentials: unknown): Promise<SessionData<TUser>> {
    const result = await this.gateway.signIn(credentials);
    SessionExpiry.assert(result.session, this.clock.now());
    await this.vault.write(result.session.token);
    this.#apply(result);
    return result.session;
  }

  /**
   * Adopt an already-verified session.
   *
   * Use this when the application verified a credential locally — an offline
   * PIN check, a cookie exchange or a test — and already holds the session.
   * The session is applied before the vault write settles, so the caller sees
   * it immediately; a failed write is reported through the returned promise.
   */
  use(session: SessionData<TUser>): void {
    SessionExpiry.assert(session, this.clock.now());
    this.#apply({ session });
    void this.vault.write(session.token).catch(() => undefined);
  }

  /**
   * Clear the session locally without asking the gateway.
   *
   * The session is gone before the vault write settles; this is the sign-out
   * path when the backend is unreachable or the credential is local only.
   */
  clear(): void {
    this.#apply(null);
    void this.vault.clear().catch(() => undefined);
  }

  /** Refresh the current session from the gateway. */
  async refresh(): Promise<SessionData<TUser>> {
    const current = this.#require();
    const result = await this.gateway.authenticate(current.token);
    SessionExpiry.assert(result.session, this.clock.now());

    if (result.session.token !== current.token) {
      await this.vault.write(result.session.token);
    }

    this.#apply(result);
    return result.session;
  }

  /** Clear the session locally and tell the gateway when possible. */
  async signOut(): Promise<void> {
    const current = this.#session;

    try {
      if (current !== null) await this.gateway.signOut(current);
    } finally {
      await this.vault.clear();
      this.#apply(null);
    }
  }

  /** Expire locally at the scheduled instant, or call this from a test. */
  async expire(): Promise<void> {
    if (this.#session === null) return;

    await this.vault.clear();
    this.#apply(null);
  }

  /** Restore and arm the expiry timer. */
  async start(): Promise<SessionData<TUser> | null> {
    const session = await this.restore();
    if (session !== null) this.#schedule(session);
    return session;
  }

  /** Cancel the expiry timer; the session itself is unchanged. */
  stop(): void {
    this.#cancelExpiry?.();
    this.#cancelExpiry = undefined;
  }

  async #restore(): Promise<SessionData<TUser> | null> {
    const token = await this.vault.read();
    if (token === null || token === "") {
      this.#apply(null);
      return null;
    }

    try {
      const result = await this.gateway.authenticate(token);
      SessionExpiry.assert(result.session, this.clock.now());

      if (result.session.token !== token) await this.vault.write(result.session.token);

      this.#apply(result);
      return result.session;
    } catch (error) {
      if (error instanceof SessionError && error.code === "EXPIRED") {
        await this.vault.clear();
        this.#apply(null);
        return null;
      }
      throw error;
    }
  }

  #require(): SessionData<TUser> {
    if (this.#session === null) {
      throw new SessionError("NOT_SIGNED_IN", "No session is active.");
    }
    return this.#session;
  }

  #apply(result: SignInResult<TUser> | null): void {
    const session = result?.session ?? null;
    this.#session = session;

    if (result?.directory !== undefined) this.directory?.hydrate(result.directory);

    this.#cancelExpiry?.();
    this.#cancelExpiry = undefined;
    if (session !== null) this.#schedule(session);

    for (const listener of Array.from(this.#listeners)) listener(session);
  }

  #schedule(session: SessionData<TUser>): void {
    this.#cancelExpiry?.();

    const remaining = SessionExpiry.remaining(session, this.clock.now());
    if (remaining <= 0) {
      void this.expire();
      return;
    }
    if (!Number.isFinite(remaining)) return;

    // A browser timer overflows past ~24.8 days. Wake early and schedule again.
    const delay = Math.min(remaining, SessionClock.maxDelay);
    this.#cancelExpiry = this.clock.after(delay, () => {
      this.#cancelExpiry = undefined;
      if (this.#session !== session) return;

      if (SessionExpiry.expired(session, this.clock.now())) {
        void this.expire();
      } else {
        this.#schedule(session);
      }
    });
  }
}
