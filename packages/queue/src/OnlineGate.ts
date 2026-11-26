// A gate that remembers the current connectivity state.
//
// It adds three things to an `OnlineSource`: a stable `online` value, manual
// override for tests and user-forced offline mode, and one source subscription
// shared by every observer.

import { BrowserOnlineSource } from "./BrowserOnlineSource.js";
import type { OnlineSource } from "./types.js";

export class OnlineGate implements OnlineSource {
  readonly #source: OnlineSource;
  readonly #listeners = new Set<(online: boolean) => void>();
  readonly #unsubscribe: () => void;

  #online: boolean;

  constructor(source: OnlineSource = new BrowserOnlineSource()) {
    this.#source = source;
    this.#online = source.online;
    this.#unsubscribe = source.subscribe((online) => this.set(online));
  }

  get online(): boolean {
    return this.#online;
  }

  subscribe(listener: (online: boolean) => void): () => void {
    this.#listeners.add(listener);
    listener(this.#online);

    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Force a state, for a test or a user-requested offline mode. */
  set(online: boolean): void {
    if (this.#online === online) return;

    this.#online = online;
    for (const listener of [...this.#listeners]) listener(online);
  }

  /** Release the source subscription. */
  dispose(): void {
    this.#unsubscribe();
    this.#listeners.clear();
  }
}
