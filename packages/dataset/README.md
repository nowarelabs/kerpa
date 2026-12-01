# `@kerpa/dataset`

A scoped read model: one document per scope (a store, a tenant, a project),
hydrated from the backend once, replaced on demand, and read synchronously by
every element on the page.

The class owns the mechanics every offline-capable screen repeats: a lazy empty
document, one fetch per scope, a change event, and a toast channel. It owns no
domain vocabulary and never mutates the document itself; the application
decides what a write means and calls `apply()` when the local model changes.

```ts
import { ScopedDataset } from "@kerpa/dataset";

interface StoreData {
  storeId: string;
  products: Product[];
  orders: Order[];
}

const data = new ScopedDataset<StoreData>({
  scope: () => session.storeId,
  empty: (storeId) => ({ storeId, products: [], orders: [] }),
  load: (storeId, signal) => api.loadDataset(storeId, signal),
});

data.subscribe(() => render());
await data.hydrate(); // false when the backend is unreachable
data.dataset.products; // the optimistic document, even before the fetch
```

`apply(document)` replaces the current scope's document and emits `change`.
`hydrate(force)` fetches at most once per scope unless forced, and joins a
concurrent fetch instead of opening a second one. `toast(message)` emits a
`toast` event for the shell to display.
