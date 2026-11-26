// Plain data for the mutation queue.
//
// A queued mutation survives a reload, so it is JSON data rather than a class.
// `MutationQueue` owns every transition; the shape stays inspectable in a bug
// report and portable to a different host.

/** Where one mutation is in its lifecycle. */
export type MutationState = "pending" | "inflight" | "dead";

/** One durable, replayable client mutation. */
export interface QueueMutation<T = unknown> {
  readonly id: string;
  readonly name: string;
  readonly payload: T;
  readonly idempotencyKey: string;
  readonly attempts: number;
  readonly maxAttempts: number;
  readonly createdAt: number;
  readonly nextAttemptAt: number;
  readonly state: MutationState;
  readonly lastError?: string;
}

/** The persisted queue. */
export interface QueueSnapshot {
  readonly version: number;
  readonly savedAt: number;
  readonly mutations: QueueMutation[];
}

/** Where a queue snapshot is persisted. */
export interface QueueStorage {
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
  remove(): Promise<void>;
}

/** Everything a handler receives when a mutation is flushed. */
export interface MutationContext {
  readonly signal: AbortSignal;
  readonly attempt: number;
  readonly idempotencyKey: string;
}

/** A network signal the queue can observe without importing a browser. */
export interface OnlineSource {
  readonly online: boolean;
  subscribe(listener: (online: boolean) => void): () => void;
}

export interface EnqueueOptions {
  /** Reuse this key to make enqueueing the same intent a no-op. */
  idempotencyKey?: string;
  /** Override the queue-wide attempt limit. */
  maxAttempts?: number;
}
