// Alarm-driven outbox delivery cell.
//
// Reads a page through `SyncFeed`, delivers it via `SyncTransport`, validates
// the peer acknowledgment with `AckWindow`, advances the cursor, and schedules
// either a short continuation alarm (`hasMore || partial`) or exponential
// backoff (`BackoffPolicy`). Never throws from `alarm()`.

import {
  Guard,
  ProblemFactory,
  Results,
  type CellContext,
  type ProblemDetails,
  type Result,
} from "@kerpa/backend";

import { AckWindow } from "./AckWindow.js";
import { BackoffPolicy } from "./BackoffPolicy.js";
import { DEFAULT_PEER, SyncFeed } from "./SyncFeed.js";
import type { SyncPage, SyncStatus, SyncTransport } from "./types.js";

export interface SyncCellStorage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<boolean | void>;
  setAlarm(scheduledTime: number): Promise<void>;
  deleteAlarm(): Promise<void>;
}

export interface SyncCellOptions {
  /** Peer used for every read, send, acknowledgment, and status call. */
  peer?: string;
  continueDelayMs?: number;
  backoff?: BackoffPolicy;
  guard?: Guard;
  onTerminalFailure?: (scope: string, problem: ProblemDetails) => Promise<void> | void;
  now?: () => number;
}

const FAILURES_KEY = "syncFailures";

export class SyncCell {
  readonly #ctx: CellContext;
  readonly #feed: SyncFeed;
  readonly #transport: SyncTransport;
  readonly #storage: SyncCellStorage;
  readonly #backoff: BackoffPolicy;
  readonly #guard: Guard;
  readonly #peer: string;
  readonly #continueDelayMs: number;
  readonly #onTerminalFailure?: (scope: string, problem: ProblemDetails) => Promise<void> | void;
  readonly #now: () => number;
  #delivering = false;

  constructor(
    ctx: CellContext,
    storage: SyncCellStorage,
    feed: SyncFeed,
    transport: SyncTransport,
    options: SyncCellOptions = {},
  ) {
    this.#ctx = ctx;
    this.#storage = storage;
    this.#feed = feed;
    this.#transport = transport;
    this.#backoff = options.backoff ?? new BackoffPolicy();
    this.#guard = options.guard ?? Guard.standard;
    this.#peer = options.peer?.trim() || DEFAULT_PEER;
    this.#continueDelayMs = options.continueDelayMs ?? 1_000;
    this.#onTerminalFailure = options.onTerminalFailure;
    this.#now = options.now ?? (() => Date.now());
  }

  status(input: { peer?: string } = {}): Promise<Result<SyncStatus>> {
    const scope = this.#requireScope();
    if (!scope.ok) return Promise.resolve(scope);
    return this.#feed.status({ scope: scope.value, peer: input.peer?.trim() || this.#peer });
  }

  readPage(input: { peer?: string; limit?: number } = {}): Promise<Result<SyncPage>> {
    const scope = this.#requireScope();
    if (!scope.ok) return Promise.resolve(scope);
    return this.#feed.readPage({
      scope: scope.value,
      peer: input.peer?.trim() || this.#peer,
      limit: input.limit,
    });
  }

  arm(): Promise<Result<{ armedAt: number }>> {
    return this.#guard.settle(async () => {
      const armedAt = this.#now();
      await this.#storage.setAlarm(armedAt);
      return Results.ok({ armedAt });
    });
  }

  disarm(): Promise<Result<{ disarmedAt: number }>> {
    return this.#guard.settle(async () => {
      await this.#storage.deleteAlarm();
      return Results.ok({ disarmedAt: this.#now() });
    });
  }

  async alarm(): Promise<void> {
    if (this.#delivering) return;
    this.#delivering = true;
    try {
      await this.#guard.attemptAsync(() => this.#deliver());
    } finally {
      this.#delivering = false;
    }
  }

  async #deliver(): Promise<void> {
    const scopeResult = this.#requireScope();
    if (!scopeResult.ok) return;
    const scope = scopeResult.value;

    const page = await this.#feed.readPage({ scope, peer: this.#peer });
    if (!page.ok) {
      await this.#retry(scope, this.#peer, page.problem);
      return;
    }

    if (page.value.events.length === 0) {
      await this.#resetFailures();
      return;
    }

    const sent = await this.#transport.send({
      scope: page.value.scope,
      peer: page.value.peer,
      events: page.value.events,
    });

    if (!sent.ok) {
      if (this.#backoff.isTerminal(sent.problem)) {
        await this.#feed.fail({
          scope,
          peer: page.value.peer,
          error: `${sent.problem.code}: ${sent.problem.detail}`,
        });
        try {
          await this.#onTerminalFailure?.(scope, sent.problem);
        } catch {
          // Notification is best effort; the terminal alarm still has to be cleared.
        } finally {
          await this.#storage.deleteAlarm();
        }
        return;
      }

      const partialSeq = AckWindow.partialFromProblem(
        { fromSeq: page.value.fromSeq, lastSeq: page.value.lastSeq },
        sent.problem,
      );
      if (partialSeq !== undefined) {
        await this.#feed.ack({ scope, peer: page.value.peer, lastSeq: partialSeq });
      }

      await this.#retry(scope, page.value.peer, sent.problem);
      return;
    }

    const decision = AckWindow.validate(
      { fromSeq: page.value.fromSeq, lastSeq: page.value.lastSeq },
      sent.value.ackedSeq,
    );
    if (!decision.ok) {
      await this.#retry(scope, page.value.peer, decision.problem);
      return;
    }

    const acked = await this.#feed.ack({
      scope,
      peer: page.value.peer,
      lastSeq: decision.value.ackedSeq,
    });
    if (!acked.ok) {
      await this.#retry(scope, page.value.peer, acked.problem);
      return;
    }

    await this.#resetFailures();

    if (page.value.hasMore || decision.value.partial) {
      await this.#storage.setAlarm(this.#now() + this.#continueDelayMs);
    }
  }

  async #retry(scope: string, peer: string, problem: ProblemDetails): Promise<void> {
    await this.#feed.fail({
      scope,
      peer,
      error: `${problem.code}: ${problem.detail}`,
    });

    const failures = (await this.#failures()) + 1;
    await this.#storage.put(FAILURES_KEY, failures);
    await this.#storage.setAlarm(this.#now() + this.#backoff.delayMs(failures));
  }

  async #resetFailures(): Promise<void> {
    if ((await this.#failures()) > 0) {
      await this.#storage.delete(FAILURES_KEY);
    }
  }

  async #failures(): Promise<number> {
    const stored = await this.#storage.get<number>(FAILURES_KEY);
    return typeof stored === "number" && Number.isFinite(stored) && stored > 0 ? stored : 0;
  }

  #requireScope(): Result<string> {
    const scope = this.#ctx.id.name ?? null;
    if (!scope) {
      return Results.fail(
        ProblemFactory.standard.problem(
          "INVALID_FORMAT",
          "SyncCell requires a scoped cell id (idFromName).",
        ),
      );
    }
    return Results.ok(scope);
  }
}
