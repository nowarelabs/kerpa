// Snapshot shape, capture and codec.
//
// The snapshot is deliberately plain JSON: rows are arrays of `[id, row]` so
// insertion order survives, and the version is checked before anything is
// restored. `EntityStore` owns applying it, so this class never mutates a store.

import type { EntityStore } from "./EntityStore.js";
import { StoreError } from "./StoreError.js";
import type { EntityKey, StoreSnapshotData, StoreTableSnapshot } from "./types.js";

export class StoreSnapshot {
  static readonly version = 1;

  static capture(store: EntityStore, savedAt: number): StoreSnapshotData {
    const entities: Record<string, StoreTableSnapshot> = {};
    for (const entity of store.entities()) entities[entity.name] = entity.snapshot();

    return { version: StoreSnapshot.version, savedAt, entities };
  }

  static encode(data: StoreSnapshotData): string {
    return JSON.stringify(data);
  }

  static decode(text: string): StoreSnapshotData {
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      throw new StoreError("INVALID_SNAPSHOT", "Snapshot is not valid JSON.");
    }
    return StoreSnapshot.validate(value);
  }

  /** Reject anything that is not a snapshot this build can restore. */
  static validate(value: unknown): StoreSnapshotData {
    if (typeof value !== "object" || value === null) {
      throw new StoreError("INVALID_SNAPSHOT", "Snapshot must be an object.");
    }

    const candidate = value as Partial<StoreSnapshotData>;
    if (candidate.version !== StoreSnapshot.version) {
      throw new StoreError(
        "SNAPSHOT_VERSION",
        `Snapshot version ${String(candidate.version)} is not ${StoreSnapshot.version}.`,
      );
    }
    if (typeof candidate.savedAt !== "number") {
      throw new StoreError("INVALID_SNAPSHOT", "Snapshot.savedAt must be a number.");
    }
    if (typeof candidate.entities !== "object" || candidate.entities === null) {
      throw new StoreError("INVALID_SNAPSHOT", "Snapshot.entities must be an object.");
    }

    for (const [name, table] of Object.entries(candidate.entities)) {
      StoreSnapshot.assertTable(name, table);
    }

    return candidate as StoreSnapshotData;
  }

  private static assertTable(name: string, value: unknown): void {
    if (typeof value !== "object" || value === null) {
      throw new StoreError("INVALID_SNAPSHOT", `Snapshot table ${name} must be an object.`);
    }

    const table = value as Partial<StoreTableSnapshot>;
    if (!Array.isArray(table.rows) || !Array.isArray(table.dirty)) {
      throw new StoreError(
        "INVALID_SNAPSHOT",
        `Snapshot table ${name} needs rows and dirty arrays.`,
      );
    }

    for (const row of table.rows) {
      if (!Array.isArray(row) || row.length !== 2) {
        throw new StoreError("INVALID_SNAPSHOT", `Snapshot table ${name} has a malformed row.`);
      }
      const id = row[0] as EntityKey;
      if (typeof id !== "string" && typeof id !== "number") {
        throw new StoreError("INVALID_SNAPSHOT", `Snapshot table ${name} has an invalid key.`);
      }
    }

    for (const entry of table.dirty) {
      if (!Array.isArray(entry) || entry.length !== 2) {
        throw new StoreError(
          "INVALID_SNAPSHOT",
          `Snapshot table ${name} has malformed dirty state.`,
        );
      }
      const [id, kind] = entry as [EntityKey, string];
      if (typeof id !== "string" && typeof id !== "number") {
        throw new StoreError(
          "INVALID_SNAPSHOT",
          `Snapshot table ${name} has an invalid dirty key.`,
        );
      }
      if (kind !== "created" && kind !== "updated" && kind !== "removed") {
        throw new StoreError(
          "INVALID_SNAPSHOT",
          `Snapshot table ${name} has an unknown dirty kind.`,
        );
      }
    }
  }
}
