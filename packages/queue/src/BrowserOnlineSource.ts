// The browser's online signal.
//
// The queue never reads `navigator` directly. This class is the one place that
// knows about `online` / `offline` events, and it degrades to "online" in a
// non-browser host so a Node-side flush still runs.

import type { OnlineSource } from "./types.js";

export class BrowserOnlineSource implements OnlineSource {
  readonly #listeners = new Set<(online: boolean) => void>();

  #watching = false;
  #previous = false;

  get online(): boolean {
    try {
      const navigator = (globalThis as { navigator?: { onLine?: boolean } }).navigator;
      if (navigator?.onLine !== undefined) return navigator.onLine;
    } catch {
      // Access can throw in exotic embeddings.
    }
    return true;
  }

  subscribe(listener: (online: boolean) => void): () => void {
    this.#listeners.add(listener);
    const online = this.online;
    this.#previous = online;
    this.#watch();
    listener(online);

    return () => {
      this.#listeners.delete(listener);
      if (this.#listeners.size === 0) this.#unwatch();
    };
  }

  #watch(): void {
    if (this.#watching) return;

    const target = globalThis as {
      addEventListener?: (name: string, listener: () => void) => void;
      removeEventListener?: (name: string, listener: () => void) => void;
    };

    target.addEventListener?.("online", this.#online);
    target.addEventListener?.("offline", this.#offline);
    this.#watching = true;
  }

  #unwatch(): void {
    if (!this.#watching) return;

    const target = globalThis as {
      removeEventListener?: (name: string, listener: () => void) => void;
    };

    target.removeEventListener?.("online", this.#online);
    target.removeEventListener?.("offline", this.#offline);
    this.#watching = false;
  }

  readonly #online = (): void => this.#publish(true);

  readonly #offline = (): void => this.#publish(false);

  #publish(online: boolean): void {
    if (online === this.#previous) return;
    this.#previous = online;
    for (const listener of Array.from(this.#listeners)) listener(online);
  }
}
