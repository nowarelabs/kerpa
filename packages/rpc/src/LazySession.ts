// One session per client, opened lazily.
//
// Concurrent first calls share one `open()`. After a disconnect, the next call
// opens a fresh session; `close()` drops the current one without throwing.

import type { RpcSession, RpcSessionFactory } from "./types.js";

export class LazySession {
  readonly #factory: RpcSessionFactory;
  #session?: RpcSession;
  #opening?: Promise<RpcSession>;

  constructor(factory: RpcSessionFactory) {
    this.#factory = factory;
  }

  get current(): RpcSession | undefined {
    return this.#session;
  }

  get closed(): boolean {
    return this.#session === undefined || this.#session.closed;
  }

  /** Return a live session, opening one at most once concurrently. */
  open(): Promise<RpcSession> {
    if (this.#session !== undefined && !this.#session.closed) {
      return Promise.resolve(this.#session);
    }
    if (this.#opening !== undefined) return this.#opening;

    const opening = this.#factory
      .open()
      .then((session) => {
        this.#session = session;
        return session;
      })
      .finally(() => {
        if (this.#opening === opening) this.#opening = undefined;
      });

    this.#opening = opening;
    return opening;
  }

  /** Drop the current session so the next call reconnects. */
  close(): void {
    const session = this.#session;
    this.#session = undefined;
    session?.close();
  }
}
