import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { Database } from "../src/Database.js";
import { LocalSqliteClient } from "../src/LocalSqliteClient.js";
import { Migrator, type MigrationFile } from "../src/Migrator.js";
import type { Result } from "../src/types.js";

const clients: LocalSqliteClient[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const client of clients.splice(0)) client.close();
});

function setup(): { client: LocalSqliteClient; db: Database; migrator: Migrator } {
  const client = new LocalSqliteClient(":memory:");
  clients.push(client);
  return { client, db: new Database(client), migrator: new Migrator(client) };
}

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`${result.problem.code}: ${result.problem.detail}`);
  return result.value;
}

async function tableExists(db: Database, name: string): Promise<boolean> {
  const rows = unwrap(
    await db.all<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
      [name],
    ),
  );
  return rows.length === 1;
}

describe("Migrator", () => {
  it("orders migrations by Unicode code point and records immutable SHA-256 checksums", async () => {
    const { db, migrator } = setup();
    await db.exec("CREATE TABLE applied_order (name TEXT)");
    const bmp = "\uE000.sql";
    const astral = "\u{10000}.sql";
    const migrations: MigrationFile[] = [
      { name: astral, sql: `INSERT INTO applied_order VALUES ('${astral}');` },
      { name: bmp, sql: `INSERT INTO applied_order VALUES ('${bmp}');` },
    ];

    expect(unwrap(await migrator.apply(migrations))).toEqual([bmp, astral]);
    expect(
      unwrap(await db.all<{ name: string }>("SELECT name FROM applied_order ORDER BY rowid")),
    ).toEqual([{ name: bmp }, { name: astral }]);
    const tracking = unwrap(
      await db.all<{ name: string; checksum: string; applied_at: number }>(
        "SELECT name, checksum, applied_at FROM _kerpa_migrations ORDER BY name",
      ),
    );
    expect(tracking.map((row) => row.name)).toEqual([bmp, astral]);
    for (const migration of migrations) {
      expect(tracking.find((row) => row.name === migration.name)?.checksum).toBe(
        createHash("sha256").update(migration.sql, "utf8").digest("hex"),
      );
    }
    expect(unwrap(await migrator.apply(migrations))).toEqual([]);
  });

  it("rolls back every pending migration when a later migration fails", async () => {
    const { db, migrator } = setup();
    const result = await migrator.apply([
      { name: "001.sql", sql: "CREATE TABLE items (id INTEGER PRIMARY KEY);" },
      { name: "002.sql", sql: "INSERT INTO items VALUES (1);" },
      { name: "003.sql", sql: "INSERT INTO items VALUES (1);" },
    ]);
    expect(result.ok).toBe(false);
    expect(await tableExists(db, "items")).toBe(false);
    expect(await tableExists(db, "_kerpa_migrations")).toBe(false);
  });

  it("rolls back migration SQL when recording tracking state fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { db, migrator } = setup();
    const result = await migrator.apply([
      {
        name: "001.sql",
        sql: "CREATE TABLE items (id INTEGER); INSERT INTO items VALUES (1); DROP TABLE _kerpa_migrations;",
      },
    ]);
    expect(result.ok).toBe(false);
    expect(await tableExists(db, "items")).toBe(false);
    expect(await tableExists(db, "_kerpa_migrations")).toBe(false);
  });

  it("rejects changed and missing applied files", async () => {
    const { db, migrator } = setup();
    const migration = { name: "001.sql", sql: "CREATE TABLE items (id INTEGER);" };
    unwrap(await migrator.apply([migration]));
    const before = unwrap(
      await db.all<{ checksum: string }>("SELECT checksum FROM _kerpa_migrations"),
    );

    const changed = await migrator.apply([{ ...migration, sql: `${migration.sql}\n-- changed` }]);
    expect(changed.ok).toBe(false);
    if (!changed.ok) expect(changed.problem.code).toBe("INVALID_FORMAT");
    expect(
      unwrap(await db.all<{ checksum: string }>("SELECT checksum FROM _kerpa_migrations")),
    ).toEqual(before);

    const missing = await migrator.apply([]);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.problem.code).toBe("INVALID_FORMAT");
  });

  it("rejects duplicate migration names", async () => {
    const { db, migrator } = setup();
    const result = await migrator.apply([
      { name: "001.sql", sql: "CREATE TABLE items (id INTEGER);" },
      { name: "001.sql", sql: "CREATE TABLE other (id INTEGER);" },
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problem.code).toBe("INVALID_FORMAT");
    expect(await tableExists(db, "items")).toBe(false);
  });

  it.each([
    "BEGIN IMMEDIATE;",
    "COMMIT;",
    "ROLLBACK;",
    "SAVEPOINT one;",
    "RELEASE one;",
    "VACUUM;",
    "PRAGMA journal_mode = WAL;",
    "PRAGMA main.journal_mode = DELETE;",
    'PRAGMA "journal_mode" = WAL;',
  ])("rejects migration-owned control: %s", async (sql) => {
    const { migrator } = setup();
    const result = await migrator.apply([{ name: "001.sql", sql }]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problem.code).toBe("INVALID_FORMAT");
  });

  it("allows transaction keywords in strings/comments and trigger bodies", async () => {
    const { db, migrator } = setup();
    const result = await migrator.apply([
      {
        name: "001.sql",
        sql: `
          CREATE TABLE items (id INTEGER PRIMARY KEY, value INTEGER);
          CREATE TABLE audit (value INTEGER);
          CREATE TRIGGER items_audit AFTER INSERT ON items BEGIN
            INSERT INTO audit VALUES (NEW.value);
          END;
          INSERT INTO items VALUES (1, 2);
          -- BEGIN; VACUUM; PRAGMA journal_mode = WAL;
          SELECT 'COMMIT;';
        `,
      },
    ]);
    expect(result.ok).toBe(true);
    expect(unwrap(await db.all<{ value: number }>("SELECT value FROM audit"))).toEqual([
      { value: 2 },
    ]);
  });

  it("upgrades a legacy tracking table without rerunning applied migrations", async () => {
    const { client, db, migrator } = setup();
    await client.executeMultiple(`
      CREATE TABLE items (id INTEGER);
      CREATE TABLE _kerpa_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL);
      INSERT INTO _kerpa_migrations VALUES ('001.sql', 123);
    `);
    const result = await migrator.apply([
      { name: "001.sql", sql: "CREATE TABLE items (id INTEGER);" },
    ]);
    expect(unwrap(result)).toEqual([]);
    const rows = unwrap(
      await db.all<{ name: string; checksum: string; applied_at: number }>(
        "SELECT name, checksum, applied_at FROM _kerpa_migrations",
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.applied_at).toBe(123);
    expect(rows[0]!.checksum).toMatch(/^[a-f0-9]{64}$/);
  });
});
