// A normalized directory of rows carried with a session.
//
// Users, stores or memberships all need the same behaviour: identify by a key,
// replace the whole set after hydration, and let a view subscribe. The
// application decides the row type and key; this class never guesses.

import { SessionError } from "./SessionError.js";
import type { DirectoryOptions, EntityKey } from "./types.js";

export class Directory<T> {
  readonly #keyOf: (row: T) => EntityKey;
  readonly #rows = new Map<EntityKey, T>();
  readonly #listeners = new Set<() => void>();

  #cache?: readonly T[];

  constructor(options: DirectoryOptions<T>) {
    this.#keyOf = options.key;
  }

  get size(): number {
    return this.#rows.size;
  }

  get(key: EntityKey): T | undefined {
    return this.#rows.get(key);
  }

  has(key: EntityKey): boolean {
    return this.#rows.has(key);
  }

  all(): readonly T[] {
    this.#cache ??= [...this.#rows.values()];
    return this.#cache;
  }

  keys(): EntityKey[] {
    return [...this.#rows.keys()];
  }

  /** Replace the directory with one server response. */
  hydrate(rows: readonly T[]): void {
    this.#rows.clear();
    for (const row of rows) this.#rows.set(this.#id(row), row);
    this.#cache = undefined;
    this.#notify();
  }

  upsert(row: T): T {
    const id = this.#id(row);
    this.#rows.set(id, row);
    this.#cache = undefined;
    this.#notify();
    return row;
  }

  remove(key: EntityKey): boolean {
    if (!this.#rows.delete(key)) return false;
    this.#cache = undefined;
    this.#notify();
    return true;
  }

  clear(): void {
    if (this.#rows.size === 0) return;
    this.#rows.clear();
    this.#cache = undefined;
    this.#notify();
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #id(row: T): EntityKey {
    const id = this.#keyOf(row);
    if (typeof id !== "string" && typeof id !== "number") {
      throw new SessionError("INVALID_DIRECTORY", "A directory row produced an invalid key.");
    }
    if (typeof id === "string" && id === "") {
      throw new SessionError("INVALID_DIRECTORY", "A directory row produced an empty key.");
    }
    return id;
  }

  #notify(): void {
    for (const listener of Array.from(this.#listeners)) listener();
  }
}
