// Snapshot validation and codec.
//
// A queue restored from malformed storage could replay an unknown mutation or
// silently drop an idempotency key. Validation happens before any item is
// accepted, and an incompatible version fails loudly.

import { QueueError } from "./QueueError.js";
import type { MutationState, QueueMutation, QueueSnapshot } from "./types.js";

const STATES = new Set<MutationState>(["pending", "inflight", "dead"]);

export class QueueSnapshotCodec {
  static readonly version = 1;

  static encode(snapshot: QueueSnapshot): string {
    return JSON.stringify(snapshot);
  }

  static decode(text: string): QueueSnapshot {
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      throw new QueueError("INVALID_SNAPSHOT", "Queue snapshot is not valid JSON.");
    }
    return QueueSnapshotCodec.validate(value);
  }

  static validate(value: unknown): QueueSnapshot {
    if (typeof value !== "object" || value === null) {
      throw new QueueError("INVALID_SNAPSHOT", "Queue snapshot must be an object.");
    }

    const candidate = value as Partial<QueueSnapshot>;
    if (candidate.version !== QueueSnapshotCodec.version) {
      throw new QueueError(
        "SNAPSHOT_VERSION",
        `Queue snapshot version ${String(candidate.version)} is not ${QueueSnapshotCodec.version}.`,
      );
    }
    if (typeof candidate.savedAt !== "number" || !Array.isArray(candidate.mutations)) {
      throw new QueueError("INVALID_SNAPSHOT", "Queue snapshot needs savedAt and mutations.");
    }

    const mutations = candidate.mutations.map((mutation) => QueueSnapshotCodec.mutation(mutation));

    return {
      version: QueueSnapshotCodec.version,
      savedAt: candidate.savedAt,
      mutations,
    };
  }

  private static mutation(value: unknown): QueueMutation {
    if (typeof value !== "object" || value === null) {
      throw new QueueError("INVALID_SNAPSHOT", "Queue mutation must be an object.");
    }

    const candidate = value as Partial<QueueMutation>;
    const text = [candidate.id, candidate.name, candidate.idempotencyKey];
    if (text.some((item) => typeof item !== "string" || item === "")) {
      throw new QueueError("INVALID_SNAPSHOT", "Queue mutation is missing an identifier.");
    }
    if (
      typeof candidate.attempts !== "number" ||
      typeof candidate.maxAttempts !== "number" ||
      typeof candidate.createdAt !== "number" ||
      typeof candidate.nextAttemptAt !== "number"
    ) {
      throw new QueueError("INVALID_SNAPSHOT", "Queue mutation has invalid counters.");
    }
    if (!STATES.has(candidate.state as MutationState)) {
      throw new QueueError("INVALID_SNAPSHOT", "Queue mutation has an unknown state.");
    }
    if (!("payload" in candidate)) {
      throw new QueueError("INVALID_SNAPSHOT", "Queue mutation is missing its payload.");
    }
    if (candidate.lastError !== undefined && typeof candidate.lastError !== "string") {
      throw new QueueError("INVALID_SNAPSHOT", "Queue mutation lastError must be a string.");
    }

    return candidate as QueueMutation;
  }
}
