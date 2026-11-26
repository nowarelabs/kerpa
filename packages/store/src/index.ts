// @kerpa/store
//
// A normalized client cache between `BaseQuery` and a real application store.
// Entity definitions fix identity and tags; `EntityStore` owns rows, dirty
// state, transactions, optimistic changes, snapshots and tag invalidation.
//
// Every behaviour is a class, one per file. Rows, changes and snapshots are
// inert JSON data, because they are persisted and replayed.

export { DirtyTracker } from "./DirtyTracker.js";
export { EntityDefinition } from "./EntityDefinition.js";
export { EntityRecordView } from "./EntityRecordView.js";
export { EntitySelector } from "./EntitySelector.js";
export { EntityStore, type StoreOptions } from "./EntityStore.js";
export { EntityTable } from "./EntityTable.js";
export { EntityView } from "./EntityView.js";
export { LocalStorageSnapshotStorage } from "./LocalStorageSnapshotStorage.js";
export { MemorySnapshotStorage } from "./MemorySnapshotStorage.js";
export { OptimisticChange } from "./OptimisticChange.js";
export { StoreError } from "./StoreError.js";
export { StoreEntity } from "./StoreEntity.js";
export { StorePersistence, type PersistenceOptions } from "./StorePersistence.js";
export { StoreSnapshot } from "./StoreSnapshot.js";
export { StoreTransaction } from "./StoreTransaction.js";
export { TagRegistry } from "./TagRegistry.js";
export type {
  DirtyEntry,
  EntityDefinitionOptions,
  EntityKey,
  MutationKind,
  SnapshotStorage,
  StoreChange,
  StoreChangeKind,
  StoreSnapshotData,
  StoreTableSnapshot,
} from "./types.js";
