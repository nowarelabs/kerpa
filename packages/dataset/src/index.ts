// @kerpa/dataset
//
// A scoped read model: one document per scope (a store, a tenant, a project),
// hydrated from the backend once, replaced on demand, and read synchronously by
// every element on the page.
//
// The class owns the mechanics every offline-capable screen repeats: a lazy
// empty document, one fetch per scope, a change event, and a toast channel. It
// owns no domain vocabulary and never mutates the document itself; the
// application decides what a write means and calls `apply()` when the local
// model changes.

export { ScopedDataset } from "./ScopedDataset.js";
export type { ScopedDatasetOptions } from "./ScopedDataset.js";
