import { expect, test } from "vite-plus/test";

import { ScopedDataset } from "../src/index.ts";

interface Document {
  storeId: string;
  rows: string[];
}

const empty = (storeId: string): Document => ({ storeId, rows: [] });

test("hands out an empty document before the backend answers", () => {
  const data = new ScopedDataset<Document>({ scope: () => "sto_1", empty });

  expect(data.loaded).toBe(false);
  expect(data.dataset).toEqual({ storeId: "sto_1", rows: [] });
  expect(data.document("sto_2")).toEqual({ storeId: "sto_2", rows: [] });
});

test("hydrates a scope at most once unless forced", async () => {
  let calls = 0;
  const data = new ScopedDataset<Document>({
    scope: () => "sto_1",
    empty,
    load: async (storeId) => {
      calls++;
      return { storeId, rows: [`row-${calls}`] };
    },
  });

  expect(await data.hydrate()).toBe(true);
  expect(await data.hydrate()).toBe(true);
  expect(calls).toBe(1);

  await data.hydrate(true);
  expect(calls).toBe(2);
});

test("keeps the optimistic document when the backend is unreachable", async () => {
  const data = new ScopedDataset<Document>({
    scope: () => "sto_1",
    empty,
    load: async () => null,
  });

  expect(await data.hydrate()).toBe(false);
  expect(data.loaded).toBe(false);
  expect(data.dataset.rows).toEqual([]);
});

test("apply replaces the document and notifies subscribers", () => {
  const data = new ScopedDataset<Document>({ scope: () => "sto_1", empty });
  let changes = 0;
  data.subscribe(() => changes++);

  data.apply({ storeId: "sto_1", rows: ["a"] });

  expect(data.loaded).toBe(true);
  expect(data.dataset.rows).toEqual(["a"]);
  expect(changes).toBe(1);
});
