// A queue sink backed by synchronous Web Storage.
//
// The same fallback rule as the store snapshot: `localStorage` may be absent or
// throw, so a private map keeps the queue usable in a worker or a test.

import type { QueueStorage } from "./types.js";

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class LocalStorageQueueStorage implements QueueStorage {
  static readonly fallback = new Map<string, string>();

  readonly key: string;
  readonly #storage: StorageLike;

  constructor(key = "kerpa.queue", storage?: StorageLike) {
    this.key = key;
    this.#storage = storage ?? LocalStorageQueueStorage.resolve();
  }

  async read(): Promise<string | null> {
    return this.#storage.getItem(this.key);
  }

  async write(value: string): Promise<void> {
    this.#storage.setItem(this.key, value);
  }

  async remove(): Promise<void> {
    this.#storage.removeItem(this.key);
  }

  private static resolve(): StorageLike {
    try {
      const local = (globalThis as { localStorage?: StorageLike }).localStorage;
      if (local !== undefined) return local;
    } catch {
      // Storage access can throw in sandboxed frames.
    }

    return {
      getItem: (key) => LocalStorageQueueStorage.fallback.get(key) ?? null,
      setItem: (key, value) => void LocalStorageQueueStorage.fallback.set(key, value),
      removeItem: (key) => void LocalStorageQueueStorage.fallback.delete(key),
    };
  }
}
