// A session vault backed by synchronous Web Storage.
//
// Only the token is persisted. The user, roles and expiry come back from the
// gateway on restore, so stale authorization data is never trusted from disk.

import type { SessionVault } from "./types.js";

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class LocalStorageVault implements SessionVault {
  static readonly fallback = new Map<string, string>();

  readonly key: string;
  readonly #storage: StorageLike;

  constructor(key = "kerpa.session", storage?: StorageLike) {
    this.key = key;
    this.#storage = storage ?? LocalStorageVault.resolve();
  }

  async read(): Promise<string | null> {
    return this.#storage.getItem(this.key);
  }

  async write(token: string): Promise<void> {
    this.#storage.setItem(this.key, token);
  }

  async clear(): Promise<void> {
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
      getItem: (key) => LocalStorageVault.fallback.get(key) ?? null,
      setItem: (key, value) => void LocalStorageVault.fallback.set(key, value),
      removeItem: (key) => void LocalStorageVault.fallback.delete(key),
    };
  }
}
