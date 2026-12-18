// Idempotent SQL migrations for the Durable Object targets.
//
// Each entity object owns one table, each collection shares the index schema,
// and presence/staging have their own small schemas. Every statement uses
// `IF NOT EXISTS`, so a Durable Object can run its migration on every wake-up.

import { AppShape } from "./AppShape.js";
import { Banner } from "./Banner.js";
import { Emitter } from "./Emitter.js";
import { Paths } from "./Paths.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";

const INDEX_SQL = `CREATE TABLE IF NOT EXISTS index_entries (
  item_id TEXT PRIMARY KEY,
  rank INTEGER NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS index_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

const PRESENCE_SQL = `CREATE TABLE IF NOT EXISTS presence_sessions (
  session TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  note_id TEXT,
  last_seen INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS presence_last_seen ON presence_sessions (last_seen DESC);
`;

const STAGING_SQL = `CREATE TABLE IF NOT EXISTS staging_entries (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  note_id TEXT,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  pulled_at INTEGER,
  sunset_at INTEGER
);

CREATE INDEX IF NOT EXISTS staging_updated_at ON staging_entries (updated_at DESC);
`;

export class MigrationEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly app: AppShape,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    const files = new Map<string, string>();

    for (const entity of this.app.entities) {
      files.set(entity.migrationFile, AppShape.migrationSql(entity.table));
    }
    if (this.app.collections.length > 0) {
      for (const collection of this.app.collections) {
        if (!files.has(collection.migrationFile)) files.set(collection.migrationFile, INDEX_SQL);
      }
    }
    if (this.app.presence !== undefined && !files.has(this.app.presence.migrationFile)) {
      files.set(this.app.presence.migrationFile, PRESENCE_SQL);
    }
    if (this.app.staging !== undefined && !files.has(this.app.staging.migrationFile)) {
      files.set(this.app.staging.migrationFile, STAGING_SQL);
    }

    return [...files.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([path, sql]) => ({
        path,
        content: `${Banner.sql(this.config, "Idempotent schema for this Durable Object.")}${sql}`,
      }));
  }

  /** Exposed for tests and for emitters that need the same migration specifier. */
  static relative(from: string, migration: string): string {
    return `${Paths.relativeSpecifier(from, migration)}?raw`;
  }
}
