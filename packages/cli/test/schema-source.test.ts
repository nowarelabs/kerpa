import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { SchemaFingerprint, type TableSchema } from "@kerpa/schema";

import { ProjectContext } from "../src/context.js";
import { loadSchema } from "../src/schema-source.js";
import { sqlSources } from "../src/sql.js";

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function temporaryProject(): Promise<ProjectContext> {
  const root = await mkdtemp(join(tmpdir(), "kerpa-schema-source-"));
  directories.push(root);
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "schema-source-test" }));
  return ProjectContext.load(root);
}

async function write(path: string, contents: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, contents, "utf8");
}

function table(name: string): TableSchema {
  return {
    name,
    columns: [
      {
        name: "id",
        type: "INTEGER",
        affinity: "integer",
        nullable: false,
        primaryKey: true,
        default: null,
        autoIncrement: false,
        generated: null,
      },
    ],
    primaryKey: ["id"],
    foreignKeys: [],
    uniques: [],
    indexes: [],
    strict: false,
    withoutRowid: false,
  };
}

describe("schema source resolution", () => {
  it("shares one configured SQL source list with runtime migrations", () => {
    expect(
      sqlSources({
        schema: { sql: ["schema/base", "schema/extra"] },
        db: { migrations: "runtime" },
      }),
    ).toEqual(["schema/base", "schema/extra"]);
    expect(sqlSources({ db: { migrations: "runtime" } })).toEqual(["runtime"]);
  });

  it("prefers configured SQL sources over a committed schema", async () => {
    const context = await temporaryProject();
    await write(join(context.root, "schema.json"), "not valid JSON");
    await write(
      join(context.root, "db/001_items.sql"),
      "CREATE TABLE items (id INTEGER PRIMARY KEY);",
    );

    const loaded = await loadSchema(context, { json: "schema.json", sql: ["db"] });

    expect(loaded.schema.tables.map((item) => item.name)).toEqual(["items"]);
    expect(loaded.source).toContain("001_items.sql");
  });

  it("reads every configured SQL source in order", async () => {
    const context = await temporaryProject();
    await write(
      join(context.root, "db/z-base/001_items.sql"),
      "CREATE TABLE items (id INTEGER PRIMARY KEY);",
    );
    await write(
      join(context.root, "db/a-extra/002_notes.sql"),
      "ALTER TABLE items ADD COLUMN name TEXT; CREATE TABLE notes (id INTEGER PRIMARY KEY);",
    );

    const loaded = await loadSchema(context, { sql: ["db/z-base", "db/a-extra"] });

    expect(loaded.schema.tables.map((item) => item.name)).toEqual(["items", "notes"]);
    expect(loaded.schema.tables[0]?.columns.map((column) => column.name)).toEqual(["id", "name"]);
  });

  it("falls back to committed JSON when no SQL source exists", async () => {
    const context = await temporaryProject();
    await write(
      join(context.root, "schema.json"),
      SchemaFingerprint.toJson({ tables: [table("items")] }),
    );

    const loaded = await loadSchema(context, { json: "schema.json" });

    expect(loaded.schema.tables.map((item) => item.name)).toEqual(["items"]);
    expect(loaded.source).toBe("schema.json");
  });

  it("prefers a configured database over SQL and committed JSON", async () => {
    const context = await temporaryProject();
    await write(
      join(context.root, "schema.json"),
      SchemaFingerprint.toJson({ tables: [table("committed")] }),
    );
    await write(
      join(context.root, "db/001.sql"),
      "CREATE TABLE migrated (id INTEGER PRIMARY KEY);",
    );
    const source = new DatabaseSync(join(context.root, "source.sqlite3"));
    source.exec("CREATE TABLE live (id INTEGER PRIMARY KEY);");
    source.close();

    const loaded = await loadSchema(context, {
      json: "schema.json",
      sql: ["db"],
      database: "source.sqlite3",
    });

    expect(loaded.schema.tables.map((item) => item.name)).toEqual(["live"]);
    expect(loaded.source).toBe("source.sqlite3");
  });
});
