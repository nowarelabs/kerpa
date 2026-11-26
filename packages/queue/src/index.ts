// @kerpa/queue
//
// A durable, serializable mutation queue between an optimistic store and the
// network. Enqueue an intent once, flush it in order, and keep the same
// idempotency key across retries, reloads and reconnects.
//
// Every behaviour is a class, one per file. A queued mutation and a snapshotted
// queue are inert data, because both survive the process that created them.

export { BackoffPolicy, type BackoffOptions } from "./BackoffPolicy.js";
export { BrowserOnlineSource } from "./BrowserOnlineSource.js";
export { Fingerprint } from "./Fingerprint.js";
export { Idempotency } from "./Idempotency.js";
export { LocalStorageQueueStorage } from "./LocalStorageQueueStorage.js";
export { MemoryQueueStorage } from "./MemoryQueueStorage.js";
export { MutationHandler } from "./MutationHandler.js";
export { MutationHandlers } from "./MutationHandlers.js";
export { MutationQueue, type MutationQueueOptions } from "./MutationQueue.js";
export { OnlineGate } from "./OnlineGate.js";
export { QueueClock } from "./QueueClock.js";
export { QueueError } from "./QueueError.js";
export { QueueSnapshotCodec } from "./QueueSnapshotCodec.js";
export type {
  EnqueueOptions,
  MutationContext,
  MutationState,
  OnlineSource,
  QueueMutation,
  QueueSnapshot,
  QueueStorage,
} from "./types.js";
