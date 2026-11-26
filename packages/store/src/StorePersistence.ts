// Debounced snapshot persistence.
//
// Persistence is a subscriber, not part of the store: a project that never
// calls `start()` keeps everything in memory. Writes are coalesced, so a burst
// of optimistic edits stores one snapshot after the burst settles.

import type { EntityStore } from "./EntityStore.js";
import { StoreSnapshot } from "./StoreSnapshot.js";
import type { SnapshotStorage } from "./types.js";

export interface PersistenceOptions {
  storage: SnapshotStorage;
  /** Coalescing window in milliseconds. Defaults to `200`. */
  delay?: number;
  /** Called when a background write fails; writes never throw into a timer. */
  onError?: (error: unknown) => void;
  /** Test seam for timers. */
  schedule?: (delay: number, task: () => void) => () => void;
}

export class StorePersistence {
  readonly #store: EntityStore;
  readonly #storage: SnapshotStorage;
  readonly #delay: number;
  readonly #schedule: (delay: number, task: () => void) => () => void;
  readonly #onError?: (error: unknown) => void;

  #unsubscribe?: () => void;
  #cancel?: () => void;
  #writing: Promise<void> = Promise.resolve();

  constructor(store: EntityStore, options: PersistenceOptions) {
    this.#store = store;
    this.#storage = options.storage;
    this.#delay = options.delay ?? 200;
    this.#schedule =
      options.schedule ??
      ((delay, task) => {
        const timer = setTimeout(task, delay);
        return () => clearTimeout(timer);
      });
    this.#onError = options.onError;
  }

  /** Restore a persisted snapshot. Returns false when there is none. */
  async load(): Promise<boolean> {
    const text = await this.#storage.read();
    if (text === null) return false;

    this.#store.restore(StoreSnapshot.decode(text));
    return true;
  }

  /** Write one snapshot now, joining an in-flight write. */
  async save(): Promise<void> {
    this.#writing = this.#writing
      .catch(() => undefined)
      .then(async () => {
        await this.#storage.write(StoreSnapshot.encode(this.#store.snapshot()));
      });

    return this.#writing;
  }

  /** Persist after every write, coalesced by `delay`. */
  start(): void {
    if (this.#unsubscribe !== undefined) return;

    this.#unsubscribe = this.#store.subscribe(() => {
      this.#cancel?.();
      this.#cancel = this.#schedule(this.#delay, () => {
        this.#cancel = undefined;
        this.save().catch((error: unknown) => this.#onError?.(error));
      });
    });
  }

  stop(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
    this.#cancel?.();
    this.#cancel = undefined;
  }

  /** Cancel a pending debounce and persist synchronously with the caller. */
  async flush(): Promise<void> {
    this.#cancel?.();
    this.#cancel = undefined;
    await this.save();
  }
}
