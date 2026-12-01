import { expect, test } from "vite-plus/test";

import { PathRouter, RemoteRecords } from "../src/index.ts";

test("routes a dotted path to one root call", () => {
  const router = new PathRouter<{ value: number }>()
    .route("value.read", (root) => root.value)
    .route("value.add", (root, [delta]) => root.value + (delta as number));

  expect(router.has("value.read")).toBe(true);
  expect(router.paths()).toEqual(["value.read", "value.add"]);
  expect(router.dispatch({ value: 2 }, "value.read", [])).toBe(2);
  expect(router.dispatch({ value: 2 }, "value.add", [3])).toBe(5);
  expect(() => router.dispatch({ value: 2 }, "missing", [])).toThrow();
});

test("table operations use the conventional service envelope", async () => {
  const calls: { path: string; input: unknown }[] = [];
  const tables = new RemoteRecords({
    call: async <T>(path: string, input?: unknown) => {
      calls.push({ path, input });
      if ((input as { operation?: string }).operation === "query") {
        return { rows: [{ id: "row_1" }] } as T;
      }
      if ((input as { operation?: string }).operation === "delete") {
        return { deleted: true } as T;
      }
      return { id: "row_1" } as T;
    },
  });

  expect(await tables.query("products", { storeId: "sto_1" })).toEqual([{ id: "row_1" }]);
  expect(await tables.create("products", { name: "Tea" })).toEqual({ id: "row_1" });
  expect(await tables.update("products", "row_1", { name: "Green tea" })).toEqual({ id: "row_1" });
  expect(await tables.upsert("products", { id: "row_1" })).toEqual({ id: "row_1" });
  expect(await tables.delete("products", "row_1")).toBe(true);

  expect(calls.map((call) => call.path)).toEqual(Array(5).fill("service.call"));
  expect(calls[1]?.input).toEqual({
    table: "products",
    operation: "create",
    input: { name: "Tea" },
  });
});
