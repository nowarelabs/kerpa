// The serializable mutation queue.
//
// One mutation is flushed at a time, in enqueue order. A failure backs off the
// head and leaves the rest untouched, which preserves causality between writes
// that touch the same row. Success removes the head; exhausting the attempt
// limit moves it to the dead-letter state instead of dropping it.
//
// Every state change is persisted before the next step, and `inflight` is
// restored as `pending` after a reload because no handler can still be running.

import { BackoffPolicy } from "./BackoffPolicy.js";
import { Idempotency } from "./Idempotency.js";
import { LocalStorageQueueStorage } from "./LocalStorageQueueStorage.js";
import { MutationHandlers } from "./MutationHandlers.js";
import { OnlineGate } from "./OnlineGate.js";
import { QueueClock } from "./QueueClock.js";
import { QueueError } from "./QueueError.js";
import { QueueSnapshotCodec } from "./QueueSnapshotCodec.js";
import type {
  EnqueueOptions,
  MutationState,
  OnlineSource,
  QueueMutation,
  QueueSnapshot,
  QueueStorage,
} from "./types.js";

export interface MutationQueueOptions {
  handlers: MutationHandlers;
  storage?: QueueStorage;
  backoff?: BackoffPolicy;
  clock?: QueueClock;
  online?: OnlineSource;
  /** Attempt limit for mutations that do not override it. Defaults to `5`. */
  maxAttempts?: number;
  /** Prefix for generated mutation ids. */
  idPrefix?: string;
}

export class MutationQueue {
  readonly handlers: MutationHandlers;
  readonly backoff: BackoffPolicy;
  readonly clock: QueueClock;

  readonly #storage: QueueStorage;
  readonly #online: OnlineGate;
  readonly #maxAttempts: number;
  readonly #prefix: string;
  readonly #listeners = new Set<(queue: MutationQueue) => void>();

  #mutations: QueueMutation[] = [];
  #flushing?: Promise<number>;
  #writing: Promise<void> = Promise.resolve();
  #unsubscribeOnline?: () => void;
  #cancelTimer?: () => void;
  #abort?: AbortController;
  #started = false;
  #sequence = 0;

  constructor(options: MutationQueueOptions) {
    this.handlers = options.handlers;
    this.backoff = options.backoff ?? new BackoffPolicy();
    this.clock = options.clock ?? new QueueClock();
    this.#storage = options.storage ?? new LocalStorageQueueStorage();
    this.#online = new OnlineGate(options.online);
    this.#maxAttempts = options.maxAttempts ?? 5;
    this.#prefix = options.idPrefix ?? "mutation";

    if (!Number.isInteger(this.#maxAttempts) || this.#maxAttempts < 1) {
      throw new QueueError("INVALID_LIMIT", "maxAttempts must be a positive integer.");
    }
  }

  get online(): boolean {
    return this.#online.online;
  }

  get started(): boolean {
    return this.#started;
  }

  get size(): number {
    return this.#mutations.length;
  }

  get pendingCount(): number {
    return this.#mutations.filter((mutation) => mutation.state === "pending").length;
  }

  get deadCount(): number {
    return this.#mutations.filter((mutation) => mutation.state === "dead").length;
  }

  /** Read the persisted queue. Returns false when there is nothing to load. */
  async load(): Promise<boolean> {
    const text = await this.#storage.read();
    if (text === null) return false;

    const snapshot = QueueSnapshotCodec.decode(text);
    this.#mutations = snapshot.mutations.map((mutation) =>
      mutation.state === "inflight" ? { ...mutation, state: "pending" } : { ...mutation },
    );

    this.#notify();
    this.#schedule();
    return true;
  }

  /**
   * Append a mutation. The same idempotency key returns the existing mutation,
   * so a retried button press cannot create a second server write.
   */
  async enqueue<T>(
    name: string,
    payload: T,
    options: EnqueueOptions = {},
  ): Promise<QueueMutation<T>> {
    this.handlers.get(name);

    const idempotencyKey = options.idempotencyKey ?? Idempotency.key(name, payload);
    const existing = this.#mutations.find((mutation) => mutation.idempotencyKey === idempotencyKey);
    if (existing !== undefined) return this.#view(existing) as QueueMutation<T>;

    const now = this.clock.now();
    const mutation: QueueMutation<T> = {
      id: this.#nextId(),
      name,
      payload,
      idempotencyKey,
      attempts: 0,
      maxAttempts: options.maxAttempts ?? this.#maxAttempts,
      createdAt: now,
      nextAttemptAt: now,
      state: "pending",
    };

    this.#mutations.push(mutation);
    await this.#persist();
    this.#notify();

    if (this.#started) void this.flush();

    return this.#view(mutation) as QueueMutation<T>;
  }

  /** Flush every currently due mutation, in order. Returns the success count. */
  flush(): Promise<number> {
    if (this.#flushing !== undefined) return this.#flushing;

    const run = this.#runFlush().finally(() => {
      if (this.#flushing === run) this.#flushing = undefined;
    });
    this.#flushing = run;
    return run;
  }

  /** Start watching connectivity and retry timers. */
  start(): void {
    if (this.#started) return;

    this.#started = true;
    this.#unsubscribeOnline = this.#online.subscribe((online) => {
      if (online) void this.flush();
      else this.#cancel();
    });

    void this.flush();
  }

  /** Stop timers and abort an in-flight handler. Pending mutations survive. */
  stop(): void {
    this.#started = false;
    this.#unsubscribeOnline?.();
    this.#unsubscribeOnline = undefined;
    this.#cancel();
    this.#abort?.abort();
  }

  subscribe(listener: (queue: MutationQueue) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  mutations(): QueueMutation[] {
    return this.#mutations.map((mutation) => this.#view(mutation));
  }

  pending(): QueueMutation[] {
    return this.#mutations
      .filter((mutation) => mutation.state === "pending")
      .map((mutation) => this.#view(mutation));
  }

  deadLetters(): QueueMutation[] {
    return this.#mutations
      .filter((mutation) => mutation.state === "dead")
      .map((mutation) => this.#view(mutation));
  }

  get(id: string): QueueMutation | undefined {
    const mutation = this.#mutations.find((candidate) => candidate.id === id);
    return mutation === undefined ? undefined : this.#view(mutation);
  }

  /** Remove one mutation regardless of state. */
  async remove(id: string): Promise<boolean> {
    const before = this.#mutations.length;
    this.#mutations = this.#mutations.filter((mutation) => mutation.id !== id);
    if (this.#mutations.length === before) return false;

    await this.#persist();
    this.#notify();
    return true;
  }

  /** Move a dead letter back to pending with a fresh attempt budget. */
  async retry(id: string): Promise<boolean> {
    const mutation = this.#mutations.find((candidate) => candidate.id === id);
    if (mutation === undefined || mutation.state !== "dead") return false;

    this.#replace(id, {
      ...mutation,
      attempts: 0,
      nextAttemptAt: this.clock.now(),
      state: "pending",
      lastError: undefined,
    });

    await this.#persist();
    this.#notify();
    if (this.#started) void this.flush();
    return true;
  }

  /** Discard every mutation and the stored snapshot. */
  async clear(): Promise<void> {
    this.#mutations = [];
    this.#cancel();
    this.#abort?.abort();
    await this.#storage.remove();
    this.#notify();
  }

  snapshot(): QueueSnapshot {
    return {
      version: QueueSnapshotCodec.version,
      savedAt: this.clock.now(),
      mutations: this.#mutations.map((mutation) => this.#view(mutation)),
    };
  }

  async #runFlush(): Promise<number> {
    if (!this.online) return 0;

    const controller = new AbortController();
    this.#abort = controller;
    this.#cancel();
    let sent = 0;

    try {
      while (this.online && !controller.signal.aborted) {
        const head = this.#head();
        if (head === undefined) break;

        const now = this.clock.now();
        if (head.nextAttemptAt > now) break;

        this.#replace(head.id, { ...head, state: "inflight" });
        await this.#persist();
        this.#notify();

        try {
          await this.handlers.get(head.name).execute(head.payload, {
            signal: controller.signal,
            attempt: head.attempts + 1,
            idempotencyKey: head.idempotencyKey,
          });

          this.#mutations = this.#mutations.filter((mutation) => mutation.id !== head.id);
          sent++;
          await this.#persist();
          this.#notify();
        } catch (error) {
          if (controller.signal.aborted) {
            this.#replace(head.id, { ...head, state: "pending" });
            await this.#persist();
            this.#notify();
            break;
          }

          const attempts = head.attempts + 1;
          const dead = attempts >= head.maxAttempts;
          const state: MutationState = dead ? "dead" : "pending";
          this.#replace(head.id, {
            ...head,
            attempts,
            state,
            nextAttemptAt: dead
              ? head.nextAttemptAt
              : this.clock.now() + this.backoff.delay(attempts),
            lastError: MutationQueue.message(error),
          });

          await this.#persist();
          this.#notify();
          break;
        }
      }
    } finally {
      if (this.#abort === controller) this.#abort = undefined;
      this.#schedule();
    }

    return sent;
  }

  #head(): QueueMutation | undefined {
    return this.#mutations.find((mutation) => mutation.state === "pending");
  }

  #replace(id: string, mutation: QueueMutation): void {
    this.#mutations = this.#mutations.map((candidate) =>
      candidate.id === id ? mutation : candidate,
    );
  }

  #schedule(): void {
    this.#cancel();
    if (!this.#started || !this.online) return;

    const next = this.#mutations.find((mutation) => mutation.state === "pending");
    if (next === undefined) return;

    const delay = Math.max(0, next.nextAttemptAt - this.clock.now());
    this.#cancelTimer = this.clock.after(delay, () => {
      this.#cancelTimer = undefined;
      void this.flush();
    });
  }

  #cancel(): void {
    this.#cancelTimer?.();
    this.#cancelTimer = undefined;
  }

  #persist(): Promise<void> {
    this.#writing = this.#writing
      .catch(() => undefined)
      .then(() => this.#storage.write(QueueSnapshotCodec.encode(this.snapshot())));

    return this.#writing;
  }

  #notify(): void {
    for (const listener of Array.from(this.#listeners)) listener(this);
  }

  #nextId(): string {
    const crypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
    if (crypto?.randomUUID !== undefined) return crypto.randomUUID();

    const now = this.clock.now().toString(36);
    const sequence = (++this.#sequence).toString(36);
    return `${this.#prefix}-${now}-${sequence}`;
  }

  #view(mutation: QueueMutation): QueueMutation {
    return { ...mutation };
  }

  private static message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
