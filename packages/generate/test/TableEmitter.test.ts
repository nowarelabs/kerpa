import { describe, expect, it } from "vite-plus/test";

import type { ColumnSchema, Schema, TableSchema } from "@kerpa/schema";

import { ConfigResolver } from "../src/ConfigResolver.js";
import { ServiceEmitter } from "../src/ServiceEmitter.js";
import { TableEmitter } from "../src/TableEmitter.js";
import { TableShape } from "../src/TableShape.js";

function column(
  name: string,
  type: string,
  affinity: ColumnSchema["affinity"],
  overrides: Partial<ColumnSchema> = {},
): ColumnSchema {
  return {
    name,
    type,
    affinity,
    nullable: false,
    primaryKey: false,
    default: null,
    autoIncrement: false,
    generated: null,
    ...overrides,
  };
}

const table: TableSchema = {
  name: "posts",
  columns: [
    column("id", "INTEGER", "integer", { primaryKey: true }),
    column("title", "TEXT", "text"),
    column("created_at", "TEXT", "text", { default: "CURRENT_TIMESTAMP" }),
    column("slug", "TEXT", "text"),
    column("total", "INTEGER", "integer", {
      generated: { expression: "length(title)", stored: false },
    }),
    column("note", "TEXT", "text", { nullable: true }),
  ],
  primaryKey: ["id"],
  foreignKeys: [],
  uniques: [],
  indexes: [],
  strict: false,
  withoutRowid: false,
};

function emitTable(): string {
  const schema: Schema = { tables: [table], fingerprint: "test" };
  const config = ConfigResolver.resolve({
    schema,
    defaults: (_table, column) => (column.name === "slug" ? "ulid" : null),
  });
  return new TableEmitter(config, new TableShape(config, table)).emit()[0]!.content;
}

describe("TableEmitter", () => {
  it("distinguishes database defaults, generated columns and writable input", () => {
    const source = emitTable();

    expect(source).toContain('databaseDefaults: ["id", "created_at"]');
    expect(source).toContain('generated: ["total"]');
    expect(source).toContain('writable: ["id", "title", "created_at", "slug", "note"]');
    expect(source).toContain('slug: "ulid"');
  });

  it("omits computed columns and makes database-filled inputs optional", () => {
    const source = emitTable();
    const newRow = source.slice(source.indexOf("export interface PostsNewRow"));

    expect(newRow).toContain("id?: number;");
    expect(newRow).toContain("title: string;");
    expect(newRow).toContain("created_at?: string;");
    expect(newRow).toContain("slug?: string;");
    expect(newRow).toContain("note?: string | null;");
    expect(newRow).not.toContain("total:");
  });

  it("excludes generated columns from update patches", () => {
    const source = emitTable();

    expect(source).toContain('export type PostsPatch = Partial<Omit<PostsRow, "id" | "total">>;');
  });

  it("runs generated count and page reads in one atomic batch", () => {
    const schema: Schema = { tables: [table], fingerprint: "test" };
    const config = ConfigResolver.resolve({ schema });
    const source = new ServiceEmitter(config, new TableShape(config, table)).one("query").content;

    expect(source).toContain("RowDecoder");
    expect(source).toContain("this.db.batch([");
    expect(source).toContain("{ sql: plan.value.countSql, args: plan.value.countArgs }");
    expect(source).toContain("{ sql: plan.value.selectSql, args: plan.value.selectArgs }");
    expect(source).not.toContain("this.db.get<{ total: number }>");
  });

  it("does not treat an INTEGER primary key as database-filled in WITHOUT ROWID tables", () => {
    const withoutRowid = { ...table, withoutRowid: true };
    const schema: Schema = { tables: [withoutRowid], fingerprint: "test" };
    const config = ConfigResolver.resolve({ schema });
    const source = new TableEmitter(config, new TableShape(config, withoutRowid)).emit()[0]!
      .content;
    const newRow = source.slice(source.indexOf("export interface PostsNewRow"));

    expect(source).toContain('databaseDefaults: ["created_at"]');
    expect(newRow).toContain("id: number;");
    expect(newRow).not.toContain("id?: number;");
  });
});
