// The base for one kind of queued mutation.
//
// A handler is the only part of the queue that knows the network. The queue
// supplies the payload, the attempt and the idempotency key, and owns retry,
// persistence and ordering around it.

import type { MutationContext } from "./types.js";

export abstract class MutationHandler<TPayload = unknown, TResult = unknown> {
  abstract execute(payload: TPayload, context: MutationContext): Promise<TResult>;
}
