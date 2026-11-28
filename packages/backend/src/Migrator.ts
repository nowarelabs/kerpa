// Node/local-only, atomic SQLite migration runner.

import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { Guard } from "./Guard.js";
import type { LocalSqliteClient } from "./LocalSqliteClient.js";
import { analyseSql, SqlContractError, type SqlToken } from "./SqlQuery.js";
import type { Result } from "./types.js";

export interface MigrationFile {
  name: string;
  sql: string;
}

interface PreparedMigration extends MigrationFile {
  checksum: string;
}

interface AppliedMigration {
  name: string;
  checksum: string;
  applied_at: number;
}

interface TableColumn {
  name: string;
  type: string;
  notnull: number;
  pk: number;
}

const TRACKING_TABLE = "_kerpa_migrations";
const UPGRADE_TABLE = "_kerpa_migrations_upgrade";

export class Migrator {
  constructor(private readonly client: LocalSqliteClient) {}

  async apply(migrations: readonly MigrationFile[]): Promise<Result<string[]>> {
    return Guard.standard.attempt(() =>
      this.client.transaction((sqlite) => {
        const prepared = prepareMigrations(migrations);
        ensureTrackingTable(sqlite, prepared);

        // This read deliberately happens after BEGIN IMMEDIATE so another
        // opener cannot apply migrations between our state read and writes.
        const applied = readApplied(sqlite);
        const byName = new Map(prepared.map((migration) => [migration.name, migration]));
        validateApplied(applied, byName);

        const appliedNames = new Set(applied.map((migration) => migration.name));
        const newlyApplied: string[] = [];
        for (const migration of prepared) {
          if (appliedNames.has(migration.name)) continue;
          sqlite.exec(migration.sql);
          sqlite
            .prepare(
              `INSERT INTO "${TRACKING_TABLE}" ("name", "checksum", "applied_at") VALUES (?, ?, ?)`,
            )
            .run(migration.name, migration.checksum, Date.now());
          newlyApplied.push(migration.name);
        }
        return newlyApplied;
      }),
    );
  }
}

function prepareMigrations(migrations: readonly MigrationFile[]): PreparedMigration[] {
  const names = new Set<string>();
  for (const migration of migrations) {
    if (!migration || typeof migration.name !== "string" || typeof migration.sql !== "string") {
      throw new SqlContractError("Each migration must have a name and SQL string.");
    }
    if (names.has(migration.name)) {
      throw new SqlContractError(`Duplicate migration name "${migration.name}".`);
    }
    names.add(migration.name);
    assertSafeMigration(migration.sql, migration.name);
  }

  return migrations
    .map((migration) => ({
      name: migration.name,
      sql: migration.sql,
      checksum: createHash("sha256").update(migration.sql, "utf8").digest("hex"),
    }))
    .sort((left, right) => compareCodePoints(left.name, right.name));
}

function ensureTrackingTable(sqlite: DatabaseSync, migrations: readonly PreparedMigration[]): void {
  const existing = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(TRACKING_TABLE);
  if (!existing) {
    createTrackingTable(sqlite, TRACKING_TABLE);
    return;
  }

  const columns = sqlite
    .prepare(`PRAGMA table_info("${TRACKING_TABLE}")`)
    .all() as unknown as TableColumn[];
  if (isTrackingSchema(columns)) return;

  const byName = new Map(migrations.map((migration) => [migration.name, migration]));
  const hasLegacyShape =
    columns.some((column) => column.name === "name") &&
    columns.some((column) => column.name === "applied_at") &&
    !columns.some((column) => column.name === "checksum");
  if (!hasLegacyShape) {
    throw new SqlContractError("The _kerpa_migrations table has an incompatible schema.");
  }

  const legacyRows = sqlite
    .prepare(`SELECT "name", "applied_at" FROM "${TRACKING_TABLE}"`)
    .all() as unknown as Array<{ name: string; applied_at: number }>;
  const seen = new Set<string>();
  createTrackingTable(sqlite, UPGRADE_TABLE);
  const insert = sqlite.prepare(
    `INSERT INTO "${UPGRADE_TABLE}" ("name", "checksum", "applied_at") VALUES (?, ?, ?)`,
  );
  for (const row of legacyRows) {
    if (seen.has(row.name)) {
      throw new SqlContractError(`Duplicate applied migration name "${row.name}".`);
    }
    seen.add(row.name);
    const migration = byName.get(row.name);
    if (!migration) {
      throw new SqlContractError(`Applied migration file "${row.name}" is missing.`);
    }
    insert.run(row.name, migration.checksum, row.applied_at);
  }
  sqlite.exec(
    `DROP TABLE "${TRACKING_TABLE}"; ALTER TABLE "${UPGRADE_TABLE}" RENAME TO "${TRACKING_TABLE}";`,
  );
}

function createTrackingTable(sqlite: DatabaseSync, name: string): void {
  sqlite.exec(`CREATE TABLE "${name}" (
    "name" TEXT PRIMARY KEY,
    "checksum" TEXT NOT NULL,
    "applied_at" INTEGER NOT NULL
  )`);
}

function isTrackingSchema(columns: readonly TableColumn[]): boolean {
  if (columns.length !== 3) return false;
  const [name, checksum, appliedAt] = columns;
  return (
    name?.name === "name" &&
    name.type.toUpperCase() === "TEXT" &&
    name.pk === 1 &&
    checksum?.name === "checksum" &&
    checksum.type.toUpperCase() === "TEXT" &&
    checksum.notnull === 1 &&
    appliedAt?.name === "applied_at" &&
    appliedAt.type.toUpperCase() === "INTEGER" &&
    appliedAt.notnull === 1
  );
}

function readApplied(sqlite: DatabaseSync): AppliedMigration[] {
  return sqlite
    .prepare(`SELECT "name", "checksum", "applied_at" FROM "${TRACKING_TABLE}"`)
    .all() as unknown as AppliedMigration[];
}

function validateApplied(
  applied: readonly AppliedMigration[],
  migrations: ReadonlyMap<string, PreparedMigration>,
): void {
  const seen = new Set<string>();
  for (const row of applied) {
    if (typeof row.name !== "string" || typeof row.checksum !== "string") {
      throw new SqlContractError("The _kerpa_migrations table contains an invalid row.");
    }
    if (seen.has(row.name)) {
      throw new SqlContractError(`Duplicate applied migration name "${row.name}".`);
    }
    seen.add(row.name);
    const migration = migrations.get(row.name);
    if (!migration) {
      throw new SqlContractError(`Applied migration file "${row.name}" is missing.`);
    }
    if (row.checksum !== migration.checksum) {
      throw new SqlContractError(`Applied migration "${row.name}" has changed.`);
    }
  }
}

function assertSafeMigration(sql: string, name: string): void {
  const analysis = analyseSql(sql, { allowPositional: true, allowMultiple: true });
  let statement: SqlToken[] = [];
  let inTrigger = false;
  for (const token of analysis.tokens) {
    if (token.kind !== "semicolon") {
      statement.push(token);
      continue;
    }
    if (inTrigger && isTriggerEnd(statement)) {
      inTrigger = false;
    } else {
      assertSafeStatement(statement, name);
    }
    if (isCreateTrigger(statement)) inTrigger = true;
    statement = [];
  }
  if (!(inTrigger && isTriggerEnd(statement))) assertSafeStatement(statement, name);
}

function isCreateTrigger(tokens: readonly SqlToken[]): boolean {
  const words = tokens
    .filter((token) => token.kind === "word")
    .map((token) => token.value.toUpperCase());
  return (
    words[0] === "CREATE" &&
    (words[1] === "TRIGGER" ||
      ((words[1] === "TEMP" || words[1] === "TEMPORARY") && words[2] === "TRIGGER"))
  );
}

function isTriggerEnd(tokens: readonly SqlToken[]): boolean {
  return (
    tokens.length === 1 && tokens[0]?.kind === "word" && tokens[0].value.toUpperCase() === "END"
  );
}

function assertSafeStatement(tokens: readonly SqlToken[], name: string): void {
  if (tokens.length === 0) return;
  const first = tokens[0];
  const keyword = first?.kind === "word" ? first.value.toUpperCase() : "";
  if (["BEGIN", "COMMIT", "END", "ROLLBACK", "SAVEPOINT", "RELEASE", "VACUUM"].includes(keyword)) {
    throw new SqlContractError(
      `Migration "${name}" contains forbidden transaction or VACUUM control.`,
    );
  }
  if (
    keyword === "PRAGMA" &&
    tokens.slice(1).some((token) => tokenKeyword(token) === "JOURNAL_MODE")
  ) {
    throw new SqlContractError(`Migration "${name}" cannot change the SQLite journal mode.`);
  }
}

function tokenKeyword(token: SqlToken): string {
  if (token.kind === "word") return token.value.toUpperCase();
  if (token.kind !== "quoted") return "";
  const value = token.value;
  if (value.length < 2) return "";
  const opening = value[0];
  const closing = opening === "[" ? "]" : opening;
  if (value[value.length - 1] !== closing) return "";
  return value
    .slice(1, -1)
    .replaceAll(closing + closing, closing)
    .toUpperCase();
}

function compareCodePoints(left: string, right: string): number {
  const leftPoints = Array.from(left);
  const rightPoints = Array.from(right);
  const length = Math.min(leftPoints.length, rightPoints.length);
  for (let index = 0; index < length; index += 1) {
    const leftPoint = leftPoints[index]!.codePointAt(0)!;
    const rightPoint = rightPoints[index]!.codePointAt(0)!;
    if (leftPoint !== rightPoint) return leftPoint - rightPoint;
  }
  return leftPoints.length - rightPoints.length;
}
