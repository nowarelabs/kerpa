import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { SchemaFingerprint, type TableSchema } from "@kerpa/schema";

import * as backend from "../src/index.js";
import { Database } from "../src/Database.js";
import { openDatabase } from "../src/LocalDatabase.js";
import { LocalSqliteClient } from "../src/LocalSqliteClient.js";
import * as sqliteEntry from "../src/sqlite.js";
import type { Result } from "../src/types.js";

const directories: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function temporaryRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "kerpa-database-"));
  directories.push(root);
  return root;
}

async function write(path: string, contents: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, contents, "utf8");
}

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`${result.problem.code}: ${result.problem.detail}`);
  return result.value;
}

function schemaTable(name: string): TableSchema {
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

describe("openDatabase", () => {
  it("bootstraps a JSON-only project once", async () => {
    const root = await temporaryRoot();
    await write(
      join(root, "src/db/schema.json"),
      SchemaFingerprint.toJson({ tables: [schemaTable("items")] }),
    );

    const first = await openDatabase({ root });
    try {
      expect(
        unwrap(
          await first.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'items'"),
        ),
      ).toEqual([{ name: "items" }]);
    } finally {
      first.close();
    }

    const second = await openDatabase({ root });
    try {
      expect(
        unwrap(
          await second.all(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'items'",
          ),
        ),
      ).toEqual([{ name: "items" }]);
    } finally {
      second.close();
    }
  });

  it("applies multiple configured migration sources in order", async () => {
    const root = await temporaryRoot();
    await write(
      join(root, "db/z-base/001_items.sql"),
      "CREATE TABLE items (id INTEGER PRIMARY KEY);",
    );
    await write(
      join(root, "db/a-extra/002_notes.sql"),
      "ALTER TABLE items ADD COLUMN name TEXT; CREATE TABLE notes (id INTEGER PRIMARY KEY);",
    );

    const database = await openDatabase({ root, migrations: ["db/z-base", "db/a-extra"] });
    try {
      expect(
        unwrap(
          await database.all(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB '_kerpa_*' ORDER BY name",
          ),
        ),
      ).toEqual([{ name: "items" }, { name: "notes" }]);
      expect(
        unwrap(await database.all("SELECT name FROM pragma_table_info('items') ORDER BY cid")),
      ).toEqual([{ name: "id" }, { name: "name" }]);
    } finally {
      database.close();
    }
  });

  it("uses root, database and migration defaults and creates the DB parent", async () => {
    const root = await temporaryRoot();
    await write(join(root, "src/db/migrations/001.sql"), "CREATE TABLE items (id INTEGER);");
    vi.spyOn(process, "cwd").mockReturnValue(root);

    const db = await openDatabase();
    expect(db).toBeInstanceOf(Database);
    await expect(access(join(root, ".kerpa/db.sqlite3"))).resolves.toBeUndefined();
    expect(
      unwrap(
        await db.all<{ name: string }>(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'items'",
        ),
      ),
    ).toHaveLength(1);
    db.close();
  });

  it("honors root, file and flat migration directory overrides", async () => {
    const root = await temporaryRoot();
    await write(join(root, "db/sql/001.sql"), "CREATE TABLE items (id INTEGER);");
    await write(join(root, "db/sql/README.txt"), "not SQL");
    await write(join(root, "db/sql/nested/002.sql"), "invalid SQL");
    await write(join(root, "db/sql/003.SQL"), "invalid SQL");

    const db = await openDatabase({
      root,
      file: "custom/nested/application.sqlite3",
      migrations: "db/sql",
    });
    await expect(access(join(root, "custom/nested/application.sqlite3"))).resolves.toBeUndefined();
    expect(
      unwrap(await db.all<{ name: string }>("SELECT name FROM _kerpa_migrations ORDER BY name")),
    ).toEqual([{ name: "001.sql" }]);
    db.close();
  });

  it("opens successfully when the migrations directory does not exist", async () => {
    const root = await temporaryRoot();
    const db = await openDatabase({ root, file: "db.sqlite3" });
    expect(unwrap(await db.all<{ name: string }>("SELECT name FROM _kerpa_migrations"))).toEqual(
      [],
    );
    db.close();
  });

  it("closes the connection before rethrowing migration failures", async () => {
    const root = await temporaryRoot();
    await write(join(root, "migrations/001.sql"), "CREATE TABLE broken;");
    const close = vi.spyOn(LocalSqliteClient.prototype, "close");
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(openDatabase({ root, migrations: "migrations" })).rejects.toThrow();
    expect(close).toHaveBeenCalledOnce();
  });

  it("supports concurrent openers without applying a migration twice", async () => {
    const root = await temporaryRoot();
    await write(join(root, "migrations/001.sql"), "CREATE TABLE items (id INTEGER);");
    const options = { root, file: "db.sqlite3", migrations: "migrations" };
    const databases = await Promise.all([openDatabase(options), openDatabase(options)]);
    try {
      for (const db of databases) {
        expect(
          unwrap(
            await db.all<{ count: number }>("SELECT COUNT(*) AS count FROM _kerpa_migrations"),
          ),
        ).toEqual([{ count: 1 }]);
      }
    } finally {
      for (const db of databases) db.close();
    }
  });

  it("exposes only openDatabase from sqlite and no Node-only helpers from root", () => {
    expect(Object.keys(sqliteEntry).sort()).toEqual([
      "isLocalSqliteServerRunning",
      "openDatabase",
      "startLocalSqliteServer",
    ]);
    expect(backend).toHaveProperty("QueryBinder");
    expect(backend).not.toHaveProperty("Migrator");
    expect(backend).not.toHaveProperty("LocalSqliteClient");
    expect(backend).toHaveProperty("D1SqlClient");
    expect(backend).toHaveProperty("Database");
  });
});
