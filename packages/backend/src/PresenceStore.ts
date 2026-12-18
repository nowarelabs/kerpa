// Ephemeral collaborator presence stored as leases.
//
// Rows live in a Durable Object's SQLite for simplicity, but a session is only
// returned while its `last_seen` is within the TTL. Stale rows are pruned on
// read; the client heartbeats before the lease expires.

import type { Database } from "./Database.js";
import { Results } from "./Results.js";
import type { Result } from "./types.js";

export interface PresenceState {
  session: string;
  name: string;
  color: string;
  noteId: string | null;
  lastSeen: number;
}

interface PresenceRow {
  session: string;
  name: string;
  color: string;
  noteId: string | null;
  lastSeen: number;
}

export class PresenceStore {
  static readonly defaultTtlMs = 30_000;
  readonly #db: Database;
  readonly ttlMs: number;

  constructor(db: Database, ttlMs = PresenceStore.defaultTtlMs) {
    this.#db = db;
    this.ttlMs = ttlMs;
  }

  async join(input: {
    session: string;
    name: string;
    color: string;
    noteId?: string | null;
    now?: number;
  }): Promise<Result<PresenceState>> {
    const now = input.now ?? Date.now();
    const noteId = input.noteId ?? null;
    const written = await this.#db.run(
      "INSERT INTO presence_sessions (session, name, color, note_id, last_seen) VALUES (?, ?, ?, ?, ?) ON CONFLICT(session) DO UPDATE SET name = excluded.name, color = excluded.color, note_id = excluded.note_id, last_seen = excluded.last_seen",
      [input.session, input.name, input.color, noteId, now],
    );
    if (!written.ok) return written;
    return Results.ok({
      session: input.session,
      name: input.name,
      color: input.color,
      noteId,
      lastSeen: now,
    });
  }

  async heartbeat(input: {
    session: string;
    noteId?: string | null;
    now?: number;
  }): Promise<Result<void>> {
    const now = input.now ?? Date.now();
    const written = await this.#db.run(
      "UPDATE presence_sessions SET note_id = ?, last_seen = ? WHERE session = ?",
      [input.noteId ?? null, now, input.session],
    );
    if (!written.ok) return written;
    return Results.ok(undefined);
  }

  async leave(session: string): Promise<Result<void>> {
    const written = await this.#db.run("DELETE FROM presence_sessions WHERE session = ?", [
      session,
    ]);
    if (!written.ok) return written;
    return Results.ok(undefined);
  }

  async list(now = Date.now()): Promise<Result<PresenceState[]>> {
    const cutoff = now - this.ttlMs;
    const pruned = await this.#db.run("DELETE FROM presence_sessions WHERE last_seen < ?", [
      cutoff,
    ]);
    if (!pruned.ok) return pruned;

    const rows = await this.#db.all<PresenceRow>(
      "SELECT session, name, color, note_id AS noteId, last_seen AS lastSeen FROM presence_sessions ORDER BY last_seen DESC, session ASC",
    );
    if (!rows.ok) return rows;
    return Results.ok(
      rows.value.map((row) => ({
        session: row.session,
        name: row.name,
        color: row.color,
        noteId: row.noteId ?? null,
        lastSeen: row.lastSeen,
      })),
    );
  }
}
