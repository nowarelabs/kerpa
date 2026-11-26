// Plain data exchanged by the store.
//
// Rows, snapshots and changes stay JSON-serialisable. Behaviour lives in the
// classes; a tag, id or dirty entry is never a class instance.

/** A stable row identity: a string or a number. */
export type EntityKey = string | number;

/** What one write did to one row. */
export type MutationKind = "created" | "updated" | "removed";

/** A mutation, or the bulk notice sent after a restore. */
export type StoreChangeKind = MutationKind | "restored";

export interface EntityDefinitionOptions<T> {
  /** The canonical entity name; also the default tag. */
  name: string;
  /** The key field, or a function when the key is derived. */
  key: (keyof T & string) | ((row: T) => EntityKey);
  /** Extra tags a row contributes, for query invalidation. */
  tags?: (row: T) => readonly string[];
  /** How an upsert combines with an existing row. Defaults to replace. */
  merge?: (current: T, incoming: T) => T;
}

/** One table changed, with the tags the change touches. */
export interface StoreChange {
  readonly entity: string;
  readonly kind: StoreChangeKind;
  readonly ids: readonly EntityKey[];
  readonly tags: readonly string[];
}

/** One row still waiting to be confirmed by the server. */
export interface DirtyEntry {
  readonly entity: string;
  readonly id: EntityKey;
  readonly kind: MutationKind;
}

/** A table serialised for a snapshot. */
export interface StoreTableSnapshot<T = unknown> {
  readonly rows: Array<[EntityKey, T]>;
  readonly dirty: Array<[EntityKey, MutationKind]>;
}

/** A whole-store snapshot. `version` guards the on-disk shape. */
export interface StoreSnapshotData {
  readonly version: number;
  readonly savedAt: number;
  readonly entities: Record<string, StoreTableSnapshot>;
}

/** Where a snapshot is persisted. Async so IndexedDB can implement it. */
export interface SnapshotStorage {
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
  remove(): Promise<void>;
}
