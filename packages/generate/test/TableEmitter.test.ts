import { describe, expect, it } from "vite-plus/test";

import * as nodeModule from "node:module";

import type { ColumnSchema, Schema, TableSchema } from "@kerpa/schema";

import * as backend from "../../backend/src/index.js";
import type {
  Database,
  Page,
  Result,
  ResultSet,
  Row,
  TableMeta,
  Value,
} from "../../backend/src/index.js";
import { ConfigResolver } from "../src/ConfigResolver.js";
import { ServiceEmitter } from "../src/ServiceEmitter.js";
import { TableEmitter } from "../src/TableEmitter.js";
import { TableShape } from "../src/TableShape.js";

const { stripTypeScriptTypes } = nodeModule as unknown as {
  stripTypeScriptTypes(source: string, options: { mode: "strip" }): string;
};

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

function resultSet(columns: string[], records: Array<Record<string, Value>>): ResultSet {
  const rows: Row[] = records.map((record) => {
    const row = { length: columns.length } as Row;
    for (const [index, name] of columns.entries()) {
      row[index] = record[name]!;
      row[name] = record[name]!;
    }
    return row;
  });
  return {
    columns,
    rows,
    rowsAffected: 0,
    lastInsertRowid: undefined,
    toJSON: () => ({ columns, rows }),
  };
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

  it("executes generated count and page reads through one atomic batch", async () => {
    const schema: Schema = { tables: [table], fingerprint: "test" };
    const config = ConfigResolver.resolve({ schema });
    const shape = new TableShape(config, table);
    const source = new ServiceEmitter(config, shape).one("query").content;
    const metadata: TableMeta = {
      name: shape.table.name,
      primaryKey: shape.table.primaryKey,
      columns: shape.columns,
      nullable: shape.nullable,
      databaseDefaults: shape.databaseDefaults,
      generated: shape.generated,
      writable: shape.writable,
      defaults: shape.defaults,
      normalisers: shape.normalisers,
    };
    const planner = new backend.Planner();
    const input = {
      orderBy: { column: "title" as const, direction: "desc" as const },
      limit: 1,
      offset: 0,
    };
    const plan = planner.queryPlans(metadata, input);
    if (!plan.ok) throw new Error(plan.problem.detail);
    const statements = [
      { sql: plan.value.countSql, args: plan.value.countArgs },
      { sql: plan.value.selectSql, args: plan.value.selectArgs },
    ];
    let batchCalls = 0;
    const database = {
      batch: async (received: unknown[]) => {
        batchCalls += 1;
        expect(received).toEqual(statements);
        return backend.Results.ok([
          resultSet(["total"], [{ total: 3 }]),
          resultSet(["id", "title"], [{ id: 2, title: "same" }]),
        ]);
      },
    } as unknown as Database;

    const classSource = source.slice(source.indexOf("export class")).replace(/^export\s+/, "");
    const output = stripTypeScriptTypes(classSource, { mode: "strip" });
    const Service = new Function(
      "Results",
      "RowDecoder",
      "TableCodecs",
      "TableService",
      "planner",
      "table",
      `${output}\nreturn PostsQueryService;`,
    )(
      backend.Results,
      backend.RowDecoder,
      backend.TableCodecs,
      backend.TableService,
      planner,
      metadata,
    ) as new (
      db: Database,
    ) => {
      call(input: unknown): Promise<Result<Page<Record<string, unknown>>>>;
    };
    const result = await new Service(database).call(input);

    expect(batchCalls).toBe(1);
    expect(result).toEqual({
      ok: true,
      value: {
        rows: [{ id: 2, title: "same" }],
        total: 3,
        limit: 1,
        offset: 0,
        hasMore: true,
      },
    });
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
