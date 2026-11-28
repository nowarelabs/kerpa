import { describe, expect, it } from "vite-plus/test";

import { Planner } from "../src/Planner.js";
import { TableInput } from "../src/TableInput.js";
import type { TableMeta } from "../src/table.js";
import type { Result } from "../src/types.js";

const meta: TableMeta = {
  name: "posts",
  primaryKey: ["id"],
  columns: ["id", "title", "created_at", "slug", "total", "note"],
  nullable: ["note"],
  databaseDefaults: ["id", "created_at"],
  generated: ["total"],
  writable: ["id", "title", "created_at", "slug", "note"],
  defaults: { slug: "ulid" },
};

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`${result.problem.code}: ${result.problem.detail}`);
  return result.value;
}

describe("query pagination", () => {
  it("orders by the complete composite primary key by default", () => {
    const planner = new Planner();
    const composite: TableMeta = {
      ...meta,
      columns: ["tenant_id", ...meta.columns],
      primaryKey: ["tenant_id", "id"],
    };
    const plan = unwrap(planner.queryPlans(composite, {}));

    expect(plan.selectSql).toContain('ORDER BY "tenant_id" ASC, "id" ASC LIMIT ? OFFSET ?');
  });

  it("adds primary-key tie-breakers to caller-selected ordering", () => {
    const planner = new Planner();
    const plan = unwrap(
      planner.queryPlans(meta, { orderBy: { column: "title", direction: "desc" } }),
    );

    expect(plan.selectSql).toContain('ORDER BY "title" DESC, "id" ASC LIMIT ? OFFSET ?');
  });
});

describe("write metadata", () => {
  it("requires only caller-supplied NOT NULL columns", () => {
    const input = new TableInput(meta);

    expect(input.complete({ title: "Hello" })).toEqual({ ok: true, value: true });
    const missing = input.complete({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.problem.detail).toContain("title");
      expect(missing.problem.detail).not.toContain("created_at");
      expect(missing.problem.detail).not.toContain("slug");
      expect(missing.problem.detail).not.toContain("total");
    }
  });

  it("fills application defaults and leaves database defaults to SQLite", () => {
    const planner = new Planner({ id: () => "generated-id", now: () => 123 });
    const plan = unwrap(planner.insertPlan(meta, { title: "Hello" }));

    expect(plan.args).toEqual(["Hello", "generated-id"]);
    expect(plan.sql).toContain('"title", "slug"');
    expect(plan.sql).not.toContain('"created_at"');
    expect(plan.sql).not.toContain('"total"');
  });

  it("uses DEFAULT VALUES when every column is database-filled", () => {
    const planner = new Planner();
    const defaultMeta: TableMeta = {
      ...meta,
      columns: ["id", "created_at"],
      nullable: [],
      generated: [],
      writable: ["id", "created_at"],
      defaults: {},
    };

    expect(unwrap(planner.insertPlan(defaultMeta, {})).sql).toContain("DEFAULT VALUES RETURNING *");
  });

  it("rejects generated columns in create and update input", () => {
    const planner = new Planner();

    expect(planner.insertPlan(meta, { title: "Hello", total: 2 }).ok).toBe(false);
    expect(planner.updatePlan(meta, "post-1", { total: 2 }).ok).toBe(false);
  });

  it("still requires an explicit primary key for upsert", () => {
    const planner = new Planner({ id: () => "generated-id" });
    const result = planner.upsertPlan(meta, { title: "Hello" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problem.detail).toContain("id");
  });
});
