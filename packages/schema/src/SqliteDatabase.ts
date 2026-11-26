// `node:sqlite` adapter.
//
// Node ships SQLite as an experimental built-in. It is loaded dynamically so
// this module can still be imported in a Worker, where `node:sqlite` does not
// exist; callers get a `SchemaError` with a stable code instead of an obscure
// module-resolution failure.
//
// The adapter is read-only. Schema tooling must never migrate or mutate the
// project database it is inspecting.

import type { SchemaSource } from "./SchemaSource.js";
import { SchemaError } from "./types.js";

interface Statement {
  all(...args: unknown[]): unknown[];
}

interface Handle {
  prepare(sql: string): Statement;
  close(): void;
}

interface SqliteModule {
  DatabaseSync: new (path: string, options?: { readOnly?: boolean }) => Handle;
}

export class SqliteDatabase implements SchemaSource {
  private constructor(private readonly handle: Handle) {}

  /** Opens a database file read-only. The caller must `close()` it. */
  static async open(path: string): Promise<SqliteDatabase> {
    const { DatabaseSync } = await SqliteDatabase.load();
    return new SqliteDatabase(new DatabaseSync(path, { readOnly: true }));
  }

  /**
   * Opens a database read-only, hands it to `read` and always closes it.
   *
   * `kerpa db check` uses this to run adapters and smoke queries without
   * loading the whole schema first.
   */
  static async use<T>(path: string, read: (db: SqliteDatabase) => Promise<T> | T): Promise<T> {
    const db = await SqliteDatabase.open(path);
    try {
      return await read(db);
    } finally {
      db.close();
    }
  }

  all<T = Record<string, unknown>>(sql: string): T[] {
    return this.handle.prepare(sql).all() as T[];
  }

  close(): void {
    this.handle.close();
  }

  private static async load(): Promise<SqliteModule> {
    const specifier = "node:sqlite";
    try {
      const module = (await import(specifier)) as Partial<SqliteModule>;
      if (typeof module.DatabaseSync !== "function") throw new Error("DatabaseSync is missing");
      return module as SqliteModule;
    } catch {
      throw new SchemaError(
        "SQLITE_UNAVAILABLE",
        "This runtime does not expose node:sqlite. Use the DDL reader (`kerpa db schema --from-sql`) or a newer Node release.",
      );
    }
  }
}
