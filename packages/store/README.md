# `@kerpa/store`

A normalized client cache between `BaseQuery` and a real application store. It
owns rows, dirty state, transactions, optimistic changes, snapshots and
tag-based invalidation. It never fetches: invalidation calls
`BaseQuery.invalidate()`, so the next `ensure()` refetches through whatever
transport that query already owns.

Rows, snapshot data and changes are plain JSON. Behaviour lives in classes, one
per file; the store never clones a class instance across a persistence boundary.

## Define and write

```ts
import { EntityDefinition, EntityStore } from "@kerpa/store";

interface Product {
  id: string;
  name: string;
  categoryId: string;
}

const store = new EntityStore();

const products = store.define(
  new EntityDefinition<Product>({
    name: "products",
    key: "id",
    tags: (product) => [`category:${product.categoryId}`],
  }),
);

products.upsert({ id: "p1", name: "Tea", categoryId: "c1" });
products.patch("p1", { name: "Green tea" });
products.remove("p1");
```

`EntityDefinition.tags()` always adds the entity name and `"<entity>:<id>"`,
then any application tags. `upsert` merges by replacement unless the definition
supplies `merge`; `patch` is a shallow merge and fails on a missing row;
`remove` of an absent row is a no-op so a retry stays idempotent.

## Read

```ts
products.get("p1");
products.all();
products.view(); // Readable<readonly Product[]>
products.record("p1"); // Readable<Product | undefined>
products.select((rows) => rows.filter((row) => row.categoryId === "c1"));
```

Apply fetched rows with `hydrate`, not `upsert`:

```ts
products.hydrate(await query.ensure());
```

`hydrate` does not enqueue a write. It also skips a row that has a pending local
change, so a refetch cannot revert an optimistic edit or resurrect a pending
delete. After the server confirms that write, replace the optimistic row with
`hydrate([saved], { force: true })`; the dirty entry is cleared.

`view()` is backed by a cached array whose identity changes only on a write to
that table, so a `BaseSelector` memoizes normally. A record view wakes only for
its own id (and for a snapshot restore).

## Transactions and optimistic changes

```ts
store.transaction(() => {
  products.upsert(...);
  const sale = sales.upsert(...);
  return sale;
});

const change = store.optimistic(() => {
  products.patch("p1", { name: "Optimistic" });
});

change.rollback(); // exact rows and dirty state from before
// or change.commit();
```

A transaction captures every table, suppresses notifications while work runs,
then emits one aggregated change per table. A throw restores the captured
snapshot. Nested transactions are rejected. Optimistic changes apply
immediately and expose an explicit undo token.

## Dirty tracking and snapshots

```ts
store.dirty();               // [{ entity, id, kind }]
store.clearDirty();          // after a full drain or a confirmed write
store.clearDirty(confirmed); // only the entries the server accepted
products.clearDirty([...]);  // one table

const data = store.snapshot();
store.restore(data);
```

`DirtyTracker` collapses create/update/remove into the net effect, so a row
created and then removed leaves no entry. Restoring a snapshot invalidates every
tracked query and wakes every view, because any row may have changed.

Persistence is a subscriber, not part of the store:

```ts
import { LocalStorageSnapshotStorage, StorePersistence } from "@kerpa/store";

const persistence = new StorePersistence(store, {
  storage: new LocalStorageSnapshotStorage("my-app.store"),
});

await persistence.load();
persistence.start(); // debounced after each write
await persistence.flush();
persistence.stop();
```

`MemorySnapshotStorage` is the in-memory double. A snapshot carries a version;
an incompatible or malformed snapshot is rejected before anything is restored.

## Tag invalidation

```ts
import { ProductListQuery } from "./queries.ts";

const query = new ProductListQuery(transport);
store.track(query, ["products", "category:c1"]);

await query.ensure();
products.upsert({ id: "p2", name: "Coffee", categoryId: "c1" });
// the store invalidated "products" and "category:c1"; the next ensure() refetches
```

`TagRegistry` maps query -> tags and tag -> queries, so one write reaches every
interested query without a global naming scheme. `store.invalidate(tags)` does
the same for a server-pushed event, and `store.invalidateAll()` covers a full
replacement.

## Classes

| Class              | Responsibility                                                  |
| :----------------- | :-------------------------------------------------------------- |
| `EntityDefinition` | Identity, tags and merge policy for one entity.                 |
| `EntityStore`      | Tables, transactions, optimistic changes, snapshots, listeners. |
| `StoreEntity`      | The write/read handle for one entity.                           |
| `EntityTable`      | Rows and dirty state for one entity.                            |
| `DirtyTracker`     | Net create/update/remove state per row.                         |
| `StoreTransaction` | One atomic group of writes.                                     |
| `OptimisticChange` | The undo token for an applied optimistic write.                 |
| `StoreSnapshot`    | Snapshot capture, validation and JSON codec.                    |
| `StorePersistence` | Debounced snapshot persistence.                                 |
| `SnapshotStorage`  | `MemorySnapshotStorage`, `LocalStorageSnapshotStorage`.         |
| `TagRegistry`      | Tag-based `BaseQuery` invalidation.                             |
| `EntityView`       | Live array view.                                                |
| `EntityRecordView` | Live row view.                                                  |
| `EntitySelector`   | Memoized projection over a table.                               |

## Runtime

The package is browser/worker code. It imports only `@kerpa/core` types and
never `node:*`; storage is an interface with an in-memory and a Web Storage
implementation.
