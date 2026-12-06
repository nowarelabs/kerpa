import { describe, expect, it } from "vite-plus/test";

import { SchemaMigration } from "../src/SchemaMigration.js";
import type { ColumnSchema, SchemaBody, TableSchema } from "../src/types.js";

function column(name: string, overrides: Partial<ColumnSchema> = {}): ColumnSchema {
  return {
    name,
    type: "TEXT",
    affinity: "text",
    nullable: true,
    primaryKey: false,
    default: null,
    autoIncrement: false,
    generated: null,
    ...overrides,
  };
}

function table(name: string, columns: ColumnSchema[]): TableSchema {
  return {
    name,
    columns,
    primaryKey: ["id"],
    foreignKeys: [],
    uniques: [],
    indexes: [],
    strict: true,
    withoutRowid: false,
  };
}

function schema(...tables: TableSchema[]): SchemaBody {
  return { tables };
}

const base = table("products", [
  column("id", { nullable: false, primaryKey: true }),
  column("name", { nullable: false }),
  column("price", { type: "INTEGER", affinity: "integer", nullable: false }),
]);

describe("schema migration planning", () => {
  it("creates a table that does not exist yet", () => {
    const plan = SchemaMigration.plan(schema(), schema(base));
    expect(plan.steps).toHaveLength(1);
    expect(plan.steps[0]?.sql).toContain('CREATE TABLE "products"');
    expect(plan.steps[0]?.destructive).toBe(false);
  });

  it("adds a nullable column in place", () => {
    const plan = SchemaMigration.plan(
      schema(base),
      schema(table("products", [...base.columns, column("note")])),
    );
    expect(plan.steps.map((step) => step.sql)).toEqual([
      'ALTER TABLE "products" ADD COLUMN "note" TEXT;',
    ]);
    expect(plan.warnings).toEqual([]);
  });

  it("warns instead of adding a required column without a default", () => {
    const plan = SchemaMigration.plan(
      schema(base),
      schema(
        table("products", [
          ...base.columns,
          column("sku", { nullable: false }),
        ]),
      ),
    );
    expect(plan.warnings[0]).toContain("NOT NULL without a default");
    expect(plan.steps[0]?.sql.startsWith("-- ALTER TABLE")).toBe(true);
  });

  it("marks dropped columns and tables as destructive", () => {
    const plan = SchemaMigration.plan(
      schema(base, table("legacy", [column("id", { nullable: false, primaryKey: true })])),
      schema(table("products", base.columns.filter((entry) => entry.name !== "price"))),
    );
    expect(plan.steps.some((step) => step.detail.includes("Drop products.price"))).toBe(true);
    expect(plan.steps.some((step) => step.detail.includes("Drop legacy"))).toBe(true);
    expect(plan.steps.every((step) => step.destructive)).toBe(true);
  });

  it("warns when a column type changes", () => {
    const plan = SchemaMigration.plan(
      schema(base),
      schema(
        table("products", [
          column("id", { nullable: false, primaryKey: true }),
          column("name", { nullable: false }),
          column("price", { type: "REAL", affinity: "real", nullable: false }),
        ]),
      ),
    );
    expect(plan.warnings[0]).toContain("products.price changed type");
    expect(plan.sql).toContain("-- WARNING: products.price changed type");
  });

  it("adds and drops indexes", () => {
    const withIndex = table("products", [
      ...base.columns,
    ]);
    withIndex.indexes = [
      {
        name: "products_name",
        unique: false,
        partial: false,
        columns: ["name"],
        sql: undefined,
      },
    ];

    const created = SchemaMigration.plan(schema(base), schema(withIndex));
    expect(created.steps.map((step) => step.sql)).toEqual([
      'CREATE INDEX "products_name" ON "products" ("name");',
    ]);

    const dropped = SchemaMigration.plan(schema(withIndex), schema(base));
    expect(dropped.steps.map((step) => step.sql)).toEqual(['DROP INDEX "products_name";']);
  });
});
