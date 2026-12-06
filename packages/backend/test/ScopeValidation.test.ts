import { describe, expect, it } from "vite-plus/test";

import { Planner } from "../src/Planner.js";
import { Scopes } from "../src/Scope.js";
import type { TableMeta } from "../src/table.js";
import { Validation } from "../src/Validation.js";
import type { Result } from "../src/types.js";

const scoped: TableMeta = {
  name: "products",
  primaryKey: ["id"],
  columns: ["id", "store_id", "name", "price"],
  nullable: [],
  databaseDefaults: ["id"],
  generated: [],
  writable: ["id", "store_id", "name", "price"],
  defaults: {},
  scope: "store_id",
};

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`${result.problem.code}: ${result.problem.detail}`);
  return result.value;
}

describe("scope enforcement", () => {
  const scope = Scopes.of("store_id", "store-1");

  it("pins the scope on insert even when the caller omits it", () => {
    const plan = unwrap(new Planner({ id: () => "p1" }).insertPlan(scoped, { name: "Tea", price: 10 }, scope));
    expect(plan.sql).toContain('"store_id"');
    expect(plan.args).toContain("store-1");
  });

  it("refuses to write a different scope", () => {
    const plan = new Planner({ id: () => "p1" }).insertPlan(
      scoped,
      { name: "Tea", price: 10, store_id: "store-2" },
      scope,
    );
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.problem.code).toBe("FORBIDDEN_ERROR");
  });

  it("adds the scope to reads and deletes", () => {
    const planner = new Planner();
    const read = unwrap(planner.byPrimaryKeyPlan(scoped, "p1", scope));
    expect(read.sql).toContain('"store_id" = ?');
    expect(read.args).toEqual(["p1", "store-1"]);

    const remove = unwrap(planner.deletePlan(scoped, "p1", scope));
    expect(remove.sql).toContain('"store_id" = ?');
    expect(remove.args).toEqual(["p1", "store-1"]);
  });

  it("requires a scope when the planner is configured to require one", () => {
    const planner = new Planner({ requireScope: true });
    const result = planner.byPrimaryKeyPlan(scoped, "p1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problem.code).toBe("UNAUTHORIZED_ERROR");
  });

  it("rejects a scope for the wrong column", () => {
    const result = new Planner().byPrimaryKeyPlan(
      scoped,
      "p1",
      Scopes.of("tenant_id", "tenant-1"),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problem.code).toBe("FORBIDDEN_ERROR");
  });

  it("leaves unscoped tables alone", () => {
    const unscoped: TableMeta = { ...scoped, scope: undefined };
    const plan = unwrap(new Planner().byPrimaryKeyPlan(unscoped, "p1", scope));
    expect(plan.sql).not.toContain('"store_id" = ?');
    expect(plan.args).toEqual(["p1"]);
  });
});

describe("schema validation", () => {
  const rules = {
    name: { type: "string" as const, required: true, minLength: 2, maxLength: 10 },
    price: { type: "integer" as const, required: true, min: 0 },
    note: { type: "string" as const, nullable: true },
  };

  it("accepts a valid record and drops nothing", () => {
    const result = Validation.record({ name: "Tea", price: 10 }, rules);
    expect(result).toEqual({ ok: true, value: { name: "Tea", price: 10 } });
  });

  it("reports every field error at once", () => {
    const result = Validation.record({ name: "T", price: -1 }, rules);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problem.errors?.map((error) => error.field)).toEqual(["name", "price"]);
  });

  it("validates partial updates only for present keys", () => {
    const result = Validation.record({ price: 3 }, rules, { partial: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({ price: 3 });
  });

  it("rejects unknown keys unless strict is disabled", () => {
    const strict = Validation.record({ name: "Tea", price: 1, extra: true }, rules);
    expect(strict.ok).toBe(false);

    const loose = Validation.record({ name: "Tea", price: 1, extra: true }, rules, {
      strict: false,
    });
    expect(loose.ok).toBe(true);
    if (!loose.ok) return;
    expect(loose.value).not.toHaveProperty("extra");
  });

  it("accepts null only for nullable fields", () => {
    expect(Validation.record({ name: "Tea", price: 1, note: null }, rules).ok).toBe(true);
    const bad = Validation.record({ name: null, price: 1 }, rules);
    expect(bad.ok).toBe(false);
  });
});
