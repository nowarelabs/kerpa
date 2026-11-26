// Expiry arithmetic.
//
// Expiry is a property of the session data, not of a timer. The manager uses
// these checks before accepting a session and to decide when to wake up.

import { SessionError } from "./SessionError.js";
import type { SessionData } from "./types.js";

export class SessionExpiry {
  static expired(session: SessionData, now: number): boolean {
    return session.expiresAt <= now;
  }

  static remaining(session: SessionData, now: number): number {
    return Math.max(0, session.expiresAt - now);
  }

  static assert(session: SessionData, now: number): void {
    if (SessionExpiry.expired(session, now)) {
      throw new SessionError("EXPIRED", "The session has expired.");
    }
  }
}
