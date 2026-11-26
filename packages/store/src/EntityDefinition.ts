// What one entity is, and how its rows become tags.
//
// A definition is immutable configuration. The store, the table and every view
// read it; none of them mutate it. Tags always include the entity name and the
// row identity, so a query can subscribe to a whole table or to one row without
// the application inventing a second naming scheme.

import { StoreError } from "./StoreError.js";
import type { EntityDefinitionOptions, EntityKey } from "./types.js";

const NAME = /^[A-Za-z_][A-Za-z0-9_.:-]*$/;

export class EntityDefinition<T> {
  readonly name: string;

  readonly #keyOf: (row: T) => EntityKey;
  readonly #tagsOf?: (row: T) => readonly string[];
  readonly #merge?: (current: T, incoming: T) => T;

  constructor(options: EntityDefinitionOptions<T>) {
    if (!NAME.test(options.name)) {
      throw new StoreError(
        "INVALID_ENTITY",
        `Entity name ${JSON.stringify(options.name)} must start with a letter or underscore.`,
      );
    }

    const key = options.key;
    this.name = options.name;
    this.#keyOf =
      typeof key === "function" ? key : (row) => EntityDefinition.field(row, key);
    this.#tagsOf = options.tags;
    this.#merge = options.merge;
  }

  /** The row identity, checked so a missing key fails at the write. */
  id(row: T): EntityKey {
    const id = this.#keyOf(row);
    if (typeof id !== "string" && typeof id !== "number") {
      throw new StoreError(
        "INVALID_KEY",
        `Entity ${this.name} produced ${String(id)} as a key; expected a string or number.`,
      );
    }
    if (typeof id === "string" && id === "") {
      throw new StoreError("INVALID_KEY", `Entity ${this.name} produced an empty key.`);
    }
    return id;
  }

  /** Every tag a row invalidates: the table, the row, then application tags. */
  tags(row: T): readonly string[] {
    const id = this.id(row);
    const tags = new Set<string>([this.name, `${this.name}:${id}`]);

    for (const tag of this.#tagsOf?.(row) ?? []) {
      if (tag !== "") tags.add(tag);
    }

    return [...tags];
  }

  /** Combine an upsert with the row it replaces; the default is replacement. */
  merge(current: T, incoming: T): T {
    return this.#merge ? this.#merge(current, incoming) : incoming;
  }

  private static field(row: unknown, name: string): EntityKey {
    const value =
      typeof row === "object" && row !== null
        ? (row as Record<string, unknown>)[name]
        : undefined;

    return value as EntityKey;
  }
}
