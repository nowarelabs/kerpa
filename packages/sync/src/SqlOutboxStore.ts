// A SQL-backed outbox and cursor store.
//
// The protocol lives in `SyncCell`/`SyncFeed`; this class only maps it onto
// three tables. Table and column names are configuration, but every identifier
// is checked before it is quoted, so a project cannot inject SQL through a
// sync descriptor.

import { ProblemFactory, Results, SqlIdentifier, type Database, type Result } from "@kerpa/backend";

import { OutboxAppender, type OutboxEntryInput } from "./OutboxAppender.js";
import type {
  ArchiveRecord,
  OutboxStore,
  SyncBacklogEntry,
  SyncCursor,
  SyncEvent,
  SyncPage,
  SyncStatus,
} from "./types.js";

export interface SqlOutboxStoreOptions {
  outboxTable?: string;
  cursorTable?: string;
  archiveTable?: string;
  scopeColumn?: string;
  now?: () => number;
}

export class SqlOutboxStore implements OutboxStore {
  readonly outboxTable: string;
  readonly cursorTable: string;
  readonly archiveTable: string;
  readonly scopeColumn: string;
  readonly #db: Database;
  readonly #now: () => number;

  constructor(db: Database, options: SqlOutboxStoreOptions = {}) {
    this.#db = db;
    this.outboxTable = identifier(options.outboxTable ?? "outbox_events", "outboxTable");
    this.cursorTable = identifier(options.cursorTable ?? "sync_cursors", "cursorTable");
    this.archiveTable = identifier(options.archiveTable ?? "sync_archive", "archiveTable");
    this.scopeColumn = identifier(options.scopeColumn ?? "scope", "scopeColumn");
    this.#now = options.now ?? (() => Date.now());
  }

  /** The DDL a project applies before using the store. */
  static schema(options: SqlOutboxStoreOptions = {}): string[] {
    const outbox = identifier(options.outboxTable ?? "outbox_events", "outboxTable");
    const cursor = identifier(options.cursorTable ?? "sync_cursors", "cursorTable");
    const archive = identifier(options.archiveTable ?? "sync_archive", "archiveTable");
    const scope = identifier(options.scopeColumn ?? "scope", "scopeColumn");

    return [
      `CREATE TABLE IF NOT EXISTS ${SqlIdentifier.quote(outbox)} (
  "id" TEXT PRIMARY KEY,
  ${SqlIdentifier.quote(scope)} TEXT NOT NULL,
  "peer" TEXT NOT NULL DEFAULT 'primary',
  "seq" INTEGER NOT NULL,
  "entity_type" TEXT NOT NULL,
  "entity_id" TEXT NOT NULL,
  "op" TEXT NOT NULL,
  "payload" TEXT,
  "created_at" INTEGER NOT NULL,
  "archived_at" INTEGER,
  "pruned_at" INTEGER
);`,
      `CREATE UNIQUE INDEX IF NOT EXISTS ${SqlIdentifier.quote(`${outbox}_scope_seq`)}
  ON ${SqlIdentifier.quote(outbox)} (${SqlIdentifier.quote(scope)}, "seq");`,
      `CREATE INDEX IF NOT EXISTS ${SqlIdentifier.quote(`${outbox}_pending`)}
  ON ${SqlIdentifier.quote(outbox)} (${SqlIdentifier.quote(scope)}, "seq") WHERE "archived_at" IS NULL;`,
      `CREATE TABLE IF NOT EXISTS ${SqlIdentifier.quote(cursor)} (
  ${SqlIdentifier.quote(scope)} TEXT NOT NULL,
  "peer" TEXT NOT NULL,
  "last_seq" INTEGER NOT NULL DEFAULT 0,
  "last_error" TEXT,
  "updated_at" INTEGER NOT NULL,
  PRIMARY KEY (${SqlIdentifier.quote(scope)}, "peer")
);`,
      `CREATE TABLE IF NOT EXISTS ${SqlIdentifier.quote(archive)} (
  "id" TEXT PRIMARY KEY,
  "object_key" TEXT NOT NULL,
  "etag" TEXT NOT NULL,
  "size_bytes" INTEGER NOT NULL,
  "archived_at" INTEGER NOT NULL
);`,
    ];
  }

  /** Append one event and assign the next sequence for its scope. */
  async append(input: OutboxEntryInput): Promise<Result<SyncEvent>> {
    const record = OutboxAppender.build(input);
    const next = await this.#db.get<{ seq: number | null }>(
      `SELECT MAX("seq") AS seq FROM ${SqlIdentifier.quote(this.outboxTable)} WHERE ${SqlIdentifier.quote(this.scopeColumn)} = ?`,
      [record.scope],
    );
    if (!next.ok) return next;
    const seq = Number(next.value?.seq ?? 0) + 1;

    const inserted = await this.#db.run(
      `INSERT INTO ${SqlIdentifier.quote(this.outboxTable)}
        ("id", ${SqlIdentifier.quote(this.scopeColumn)}, "peer", "seq", "entity_type", "entity_id", "op", "payload", "created_at")
       VALUES (?, ?, 'primary', ?, ?, ?, ?, ?, ?)`,
      [
        record.id,
        record.scope,
        seq,
        record.entityType,
        record.entityId,
        record.op,
        JSON.stringify(input.data ?? null),
        record.createdAt,
      ],
    );
    if (!inserted.ok) return inserted;

    return Results.ok({
      id: record.id,
      scope: record.scope,
      seq,
      entityType: record.entityType,
      entityId: record.entityId,
      op: record.op,
      payload: input.data,
      createdAt: record.createdAt,
    });
  }

  async readPage(scope: string, peer: string, limit: number): Promise<Result<SyncPage>> {
    const cursor = await this.#cursor(scope, peer);
    if (!cursor.ok) return cursor;

    const rows = await this.#db.all<EventRow>(
      `SELECT ${this.#eventColumns()} FROM ${SqlIdentifier.quote(this.outboxTable)}
        WHERE ${SqlIdentifier.quote(this.scopeColumn)} = ? AND "seq" > ? AND "pruned_at" IS NULL
        ORDER BY "seq" ASC LIMIT ?`,
      [scope, cursor.value.lastSeq, limit],
    );
    if (!rows.ok) return rows;

    const events = rows.value.map(toEvent);
    const lastSeq = events.length > 0 ? events[events.length - 1]!.seq : cursor.value.lastSeq;
    return Results.ok({
      scope,
      peer,
      fromSeq: cursor.value.lastSeq,
      lastSeq,
      events,
      hasMore: events.length === limit,
      readAt: this.#now(),
    });
  }

  async ack(scope: string, peer: string, lastSeq: number): Promise<Result<SyncCursor>> {
    if (!Number.isInteger(lastSeq) || lastSeq < 0) {
      return Results.fail(
        ProblemFactory.standard.problem(
          "VALIDATION_ERROR",
          "lastSeq must be a non-negative integer.",
        ),
      );
    }

    const head = await this.#head(scope);
    if (!head.ok) return head;
    if (lastSeq > head.value) {
      return Results.fail(
        ProblemFactory.standard.problem(
          "VALIDATION_ERROR",
          `Cannot acknowledge ${lastSeq} beyond the current head ${head.value} for ${scope}.`,
        ),
      );
    }

    const current = await this.#cursor(scope, peer);
    if (!current.ok) return current;
    const next = Math.max(current.value.lastSeq, lastSeq);
    const written = await this.#writeCursor(scope, peer, next, null);
    if (!written.ok) return written;
    return Results.ok({
      scope,
      peer,
      lastSeq: next,
      lastError: null,
      updatedAt: this.#now(),
    });
  }

  async fail(scope: string, peer: string, error: string): Promise<Result<SyncCursor>> {
    const current = await this.#cursor(scope, peer);
    if (!current.ok) return current;
    const written = await this.#writeCursor(scope, peer, current.value.lastSeq, error);
    if (!written.ok) return written;
    return Results.ok({
      scope,
      peer,
      lastSeq: current.value.lastSeq,
      lastError: error,
      updatedAt: this.#now(),
    });
  }

  async status(scope: string, peer: string): Promise<Result<SyncStatus>> {
    const cursor = await this.#cursor(scope, peer);
    if (!cursor.ok) return cursor;
    const head = await this.#head(scope);
    if (!head.ok) return head;
    const backlog = await this.#db.get<{ total: number }>(
      `SELECT COUNT(*) AS total FROM ${SqlIdentifier.quote(this.outboxTable)}
        WHERE ${SqlIdentifier.quote(this.scopeColumn)} = ? AND "seq" > ? AND "pruned_at" IS NULL`,
      [scope, cursor.value.lastSeq],
    );
    if (!backlog.ok) return backlog;

    return Results.ok({
      scope,
      peer,
      lastSeq: cursor.value.lastSeq,
      headSeq: head.value,
      backlog: Number(backlog.value?.total ?? 0),
      lastError: cursor.value.lastError,
      updatedAt: cursor.value.updatedAt || null,
    });
  }

  async backlog(): Promise<Result<SyncBacklogEntry[]>> {
    const rows = await this.#db.all<{
      scope: string;
      peer: string;
      last_seq: number;
      last_error: string | null;
      backlog: number;
    }>(
      `SELECT * FROM (
         SELECT c.${SqlIdentifier.quote(this.scopeColumn)} AS scope, c."peer" AS peer,
                c."last_seq" AS last_seq, c."last_error" AS last_error,
                (SELECT COUNT(*) FROM ${SqlIdentifier.quote(this.outboxTable)} o
                  WHERE o.${SqlIdentifier.quote(this.scopeColumn)} = c.${SqlIdentifier.quote(this.scopeColumn)}
                    AND o."seq" > c."last_seq" AND o."pruned_at" IS NULL) AS backlog
           FROM ${SqlIdentifier.quote(this.cursorTable)} c
       ) WHERE backlog > 0`,
    );
    if (!rows.ok) return rows;
    return Results.ok(
      rows.value.map((row) => ({
        scope: row.scope,
        peer: row.peer,
        backlog: Number(row.backlog),
        lastError: row.last_error,
      })),
    );
  }

  async listToArchive(limit: number): Promise<Result<SyncEvent[]>> {
    const rows = await this.#db.all<EventRow>(
      `SELECT ${this.#eventColumns("o")} FROM ${SqlIdentifier.quote(this.outboxTable)} o
        WHERE o."archived_at" IS NULL AND o."pruned_at" IS NULL
          AND EXISTS (
            SELECT 1 FROM ${SqlIdentifier.quote(this.cursorTable)} c
             WHERE c.${SqlIdentifier.quote(this.scopeColumn)} = o.${SqlIdentifier.quote(this.scopeColumn)}
               AND o."seq" <= c."last_seq"
          )
        ORDER BY o.${SqlIdentifier.quote(this.scopeColumn)}, o."seq"
        LIMIT ?`,
      [limit],
    );
    if (!rows.ok) return rows;
    return Results.ok(rows.value.map(toEvent));
  }

  async markArchived(event: SyncEvent, record: ArchiveRecord): Promise<Result<boolean>> {
    const marker = await this.#db.run(
      `INSERT OR IGNORE INTO ${SqlIdentifier.quote(this.archiveTable)}
        ("id", "object_key", "etag", "size_bytes", "archived_at")
       VALUES (?, ?, ?, ?, ?)`,
      [record.id, record.objectKey, record.etag, record.sizeBytes, record.archivedAt],
    );
    if (!marker.ok) return marker;
    if (marker.value.changes === 0) return Results.ok(false);

    const updated = await this.#db.run(
      `UPDATE ${SqlIdentifier.quote(this.outboxTable)} SET "archived_at" = ? WHERE "id" = ?`,
      [record.archivedAt, event.id],
    );
    if (!updated.ok) return updated;
    return Results.ok(updated.value.changes > 0);
  }

  async listToPrune(cutoff: number, limit: number): Promise<Result<SyncEvent[]>> {
    const rows = await this.#db.all<EventRow>(
      `SELECT ${this.#eventColumns()} FROM ${SqlIdentifier.quote(this.outboxTable)}
        WHERE "archived_at" IS NOT NULL AND "archived_at" <= ? AND "pruned_at" IS NULL
        ORDER BY "archived_at" ASC LIMIT ?`,
      [cutoff, limit],
    );
    if (!rows.ok) return rows;
    return Results.ok(rows.value.map(toEvent));
  }

  async pruneEvent(id: string, cutoff: number): Promise<Result<boolean>> {
    const pruned = await this.#db.run(
      `UPDATE ${SqlIdentifier.quote(this.outboxTable)}
          SET "payload" = NULL, "pruned_at" = ?
        WHERE "id" = ? AND "archived_at" IS NOT NULL AND "archived_at" <= ? AND "pruned_at" IS NULL`,
      [this.#now(), id, cutoff],
    );
    if (!pruned.ok) return pruned;
    return Results.ok(pruned.value.changes > 0);
  }

  async #cursor(scope: string, peer: string): Promise<Result<SyncCursor>> {
    const row = await this.#db.get<CursorRow>(
      `SELECT * FROM ${SqlIdentifier.quote(this.cursorTable)}
        WHERE ${SqlIdentifier.quote(this.scopeColumn)} = ? AND "peer" = ?`,
      [scope, peer],
    );
    if (!row.ok) return row;
    if (row.value === null) {
      return Results.ok({ scope, peer, lastSeq: 0, lastError: null, updatedAt: 0 });
    }
    return Results.ok({
      scope,
      peer,
      lastSeq: Number(row.value.last_seq),
      lastError: row.value.last_error,
      updatedAt: Number(row.value.updated_at),
    });
  }

  async #writeCursor(
    scope: string,
    peer: string,
    lastSeq: number,
    error: string | null,
  ): Promise<Result<true>> {
    const result = await this.#db.run(
      `INSERT INTO ${SqlIdentifier.quote(this.cursorTable)}
        (${SqlIdentifier.quote(this.scopeColumn)}, "peer", "last_seq", "last_error", "updated_at")
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (${SqlIdentifier.quote(this.scopeColumn)}, "peer")
       DO UPDATE SET "last_seq" = excluded."last_seq", "last_error" = excluded."last_error",
                     "updated_at" = excluded."updated_at"`,
      [scope, peer, lastSeq, error, this.#now()],
    );
    if (!result.ok) return result;
    return Results.ok(true);
  }

  #eventColumns(alias = ""): string {
    const prefix = alias === "" ? "" : `${alias}.`;
    return [
      `${prefix}"id"`,
      `${prefix}${SqlIdentifier.quote(this.scopeColumn)} AS "scope"`,
      `${prefix}"seq"`,
      `${prefix}"entity_type"`,
      `${prefix}"entity_id"`,
      `${prefix}"op"`,
      `${prefix}"payload"`,
      `${prefix}"created_at"`,
    ].join(", ");
  }

  async #head(scope: string): Promise<Result<number>> {
    const row = await this.#db.get<{ seq: number | null }>(
      `SELECT MAX("seq") AS seq FROM ${SqlIdentifier.quote(this.outboxTable)} WHERE ${SqlIdentifier.quote(this.scopeColumn)} = ?`,
      [scope],
    );
    if (!row.ok) return row;
    return Results.ok(Number(row.value?.seq ?? 0));
  }
}

interface EventRow {
  id: string;
  scope: string;
  seq: number;
  entity_type: string;
  entity_id: string;
  op: "insert" | "update" | "delete";
  payload: string | null;
  created_at: number;
}

interface CursorRow {
  scope: string;
  peer: string;
  last_seq: number;
  last_error: string | null;
  updated_at: number;
}

function toEvent(row: EventRow): SyncEvent {
  return {
    id: row.id,
    scope: row.scope,
    seq: Number(row.seq),
    entityType: row.entity_type,
    entityId: row.entity_id,
    op: row.op,
    payload: row.payload === null ? null : JSON.parse(row.payload),
    createdAt: Number(row.created_at),
  };
}

function identifier(value: string, label: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) {
    throw new Error(`${label} "${value}" is not a valid SQL identifier.`);
  }
  return value;
}
