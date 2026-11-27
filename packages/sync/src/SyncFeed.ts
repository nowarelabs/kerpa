// The `read -> send -> ack` feed over an `OutboxStore`.

import { ProblemFactory, Results, type Result } from "@kerpa/backend";

import type { OutboxStore, SyncCursor, SyncPage, SyncStatus } from "./types.js";

export const DEFAULT_PEER = "primary";
export const DEFAULT_PAGE_LIMIT = 50;
export const MAX_PAGE_LIMIT = 200;

export class SyncFeed {
  constructor(
    private readonly store: OutboxStore,
    private readonly defaultPeer: string = DEFAULT_PEER,
  ) {}

  readPage(input: { scope: string; peer?: string; limit?: number }): Promise<Result<SyncPage>> {
    const scope = input.scope.trim();
    if (!scope) {
      return Promise.resolve(
        Results.fail(ProblemFactory.standard.problem("VALIDATION_ERROR", "scope is required.")),
      );
    }
    const peer = input.peer?.trim() || this.defaultPeer;
    const limit = Math.max(1, Math.min(input.limit ?? DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT));
    return this.store.readPage(scope, peer, limit);
  }

  async ack(input: { scope: string; peer?: string; lastSeq: number }): Promise<Result<SyncCursor>> {
    const scope = input.scope.trim();
    if (!scope) {
      return Results.fail(
        ProblemFactory.standard.problem("VALIDATION_ERROR", "scope is required."),
      );
    }
    if (!Number.isInteger(input.lastSeq) || input.lastSeq < 0) {
      return Results.fail(
        ProblemFactory.standard.problem(
          "VALIDATION_ERROR",
          "lastSeq must be a non-negative integer.",
        ),
      );
    }
    const peer = input.peer?.trim() || this.defaultPeer;
    const status = await this.store.status(scope, peer);
    if (!status.ok) return status;
    if (input.lastSeq > status.value.headSeq) {
      return Results.fail(
        ProblemFactory.standard.problem(
          "VALIDATION_ERROR",
          `Cannot acknowledge ${input.lastSeq} beyond the current head ${status.value.headSeq} for ${scope}.`,
        ),
      );
    }
    return this.store.ack(scope, peer, input.lastSeq);
  }

  fail(input: { scope: string; peer?: string; error: string }): Promise<Result<SyncCursor>> {
    const scope = input.scope.trim();
    if (!scope) {
      return Promise.resolve(
        Results.fail(ProblemFactory.standard.problem("VALIDATION_ERROR", "scope is required.")),
      );
    }
    const peer = input.peer?.trim() || this.defaultPeer;
    return this.store.fail(scope, peer, input.error);
  }

  status(input: { scope: string; peer?: string }): Promise<Result<SyncStatus>> {
    const scope = input.scope.trim();
    if (!scope) {
      return Promise.resolve(
        Results.fail(ProblemFactory.standard.problem("VALIDATION_ERROR", "scope is required.")),
      );
    }
    const peer = input.peer?.trim() || this.defaultPeer;
    return this.store.status(scope, peer);
  }
}
