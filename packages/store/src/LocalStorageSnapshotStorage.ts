// A snapshot sink backed by synchronous Web Storage.
//
// `localStorage` can throw in sandboxed frames, so resolution falls back to a
// private map. The public surface stays async, which keeps it interchangeable
// with an IndexedDB implementation.

import type { StorageLike } from "@kerpa/core";

import type { SnapshotStorage } from "./types.js";

export class LocalStorageSnapshotStorage implements SnapshotStorage {
  static readonly fallback = new Map<string, string>();

  readonly key: string;
  readonly #storage: StorageLike;

  constructor(key = "kerpa.store", storage?: StorageLike) {
    this.key = key;
    this.#storage = storage ?? LocalStorageSnapshotStorage.resolve();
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
      getItem: (key) => LocalStorageSnapshotStorage.fallback.get(key) ?? null,
      setItem: (key, value) => void LocalStorageSnapshotStorage.fallback.set(key, value),
      removeItem: (key) => void LocalStorageSnapshotStorage.fallback.delete(key),
    };
  }
}
