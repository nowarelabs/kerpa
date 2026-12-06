// Short-lived PIN sessions.
//
// A PIN sign-in does not go through better-auth's email/password flow. It gets
// its own opaque token, held in memory by default. The interface is small so a
// deployment can back it with the database or a Durable Object instead.

import type { DirectoryUser } from "./Directory.js";

export interface PinSession {
  token: string;
  userId: string;
  storeId: string;
  roleId: string;
  name: string;
  email: string;
  issuedAt: number;
  expiresAt: number;
}

export interface PinSessionStore {
  issue(user: DirectoryUser, ttlMs: number): PinSession;
  get(token: string): PinSession | null;
  revoke(token: string): boolean;
}

export interface PinSessionsOptions {
  /** Session lifetime. Defaults to 12 hours, one shift. */
  ttlMs?: number;
  now?: () => number;
}

export class PinSessions implements PinSessionStore {
  readonly #sessions = new Map<string, PinSession>();
  readonly #ttlMs: number;
  readonly #now: () => number;

  constructor(options: PinSessionsOptions = {}) {
    this.#ttlMs = options.ttlMs ?? 12 * 60 * 60 * 1000;
    this.#now = options.now ?? (() => Date.now());
  }

  issue(user: DirectoryUser, ttlMs = this.#ttlMs): PinSession {
    const now = this.#now();
    const session: PinSession = {
      token: `pin_${randomToken()}`,
      userId: user.id,
      storeId: user.storeId,
      roleId: user.roleId,
      name: user.name,
      email: user.email,
      issuedAt: now,
      expiresAt: now + ttlMs,
    };
    this.#sessions.set(session.token, session);
    return session;
  }

  get(token: string): PinSession | null {
    const session = this.#sessions.get(token);
    if (session === undefined) return null;
    if (session.expiresAt <= this.#now()) {
      this.#sessions.delete(token);
      return null;
    }
    return session;
  }

  revoke(token: string): boolean {
    return this.#sessions.delete(token);
  }

  /** Drop expired sessions. Call from a sweep or on issue in a long-lived process. */
  sweep(): number {
    const now = this.#now();
    let removed = 0;
    for (const [token, session] of this.#sessions) {
      if (session.expiresAt <= now) {
        this.#sessions.delete(token);
        removed += 1;
      }
    }
    return removed;
  }
}

function randomToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
