// Outbox entry builder for transactional domain writes.
//
// Builds an outbox record or parameterized SQL `InStatement` without executing
// it, so the caller keeps full control over the `db.batch()` transaction.

import { Ulid, type InStatement } from "@kerpa/backend";

import type { OutboxOp } from "./types.js";

export interface OutboxEntryInput {
  scope: string;
  entityType: string;
  entityId: string;
  op: OutboxOp;
  data: unknown;
  id?: string;
  createdAt?: number;
}

export interface OutboxRecord {
  id: string;
  scope: string;
  entityType: string;
  entityId: string;
  op: OutboxOp;
  payload: string;
  createdAt: number;
}

export class OutboxAppender {
  static build(input: OutboxEntryInput): OutboxRecord {
    return {
      id: input.id ?? Ulid.generate(),
      scope: input.scope,
      entityType: input.entityType,
      entityId: input.entityId,
      op: input.op,
      payload: JSON.stringify(input.data ?? null),
      createdAt: input.createdAt ?? Date.now(),
    };
  }

  static toStatement(sql: string, input: OutboxEntryInput): InStatement {
    const record = OutboxAppender.build(input);
    return {
      sql,
      args: [
        record.id,
        record.scope,
        record.entityType,
        record.entityId,
        record.op,
        record.payload,
        record.createdAt,
      ],
    };
  }
}
