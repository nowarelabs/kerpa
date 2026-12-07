// Client schema version and upgrade path.
//
// An offline client caches data under the schema it hydrated from. When the
// server's schema moves, the cached shape is stale and the client must repair
// or discard it before trusting the cache again. `ClientSchema` remembers the
// last version it reconciled and runs the registered upgrades in order, so an
// app declares an upgrade per schema change instead of guarding every read.

export interface VersionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** One step that moves the local cache from `version - 1` to `version`. */
export interface SchemaUpgrade {
  /** The version this step produces; upgrades run in ascending order. */
  version: number;
  /** Human-readable note for logs. */
  describe?: string;
  run(): void | Promise<void>;
}

export interface ClientSchemaOptions {
  /** The version of the schema this build expects. */
  version: number;
  /** Ordered upgrade steps. */
  upgrades?: SchemaUpgrade[];
  /** Where the last reconciled version is kept. Defaults to `localStorage`. */
  storage?: VersionStorage;
  /** Storage key. Defaults to `kerpa:schema-version`. */
  storageKey?: string;
}

export interface MigrateResult {
  from: number;
  to: number;
  /** The versions whose upgrade ran, in order. */
  applied: number[];
}

export class ClientSchema {
  readonly #storage: VersionStorage;
  readonly #key: string;
  readonly #upgrades: SchemaUpgrade[];
  #version: number;

  constructor(options: ClientSchemaOptions) {
    this.#storage = options.storage ?? memory();
    this.#key = options.storageKey ?? "kerpa:schema-version";
    this.#upgrades = [...(options.upgrades ?? [])].sort((a, b) => a.version - b.version);
    this.#version = this.#read() ?? options.version;
  }

  /** The schema version this client last reconciled. */
  get version(): number {
    return this.#version;
  }

  /** True when `serverVersion` differs from the last reconciled version. */
  isStale(serverVersion: number): boolean {
    return this.#version !== serverVersion;
  }

  /**
   * Run every upgrade needed to reach `serverVersion` and record it. Upgrades
   * are forward-only, so a rollback runs none. The recorded version always
   * matches `serverVersion`: stepping back and forward again re-runs the
   * forward steps from the version the server last reported.
   */
  async migrate(serverVersion: number): Promise<MigrateResult> {
    const from = this.#version;
    const pending = this.#upgrades.filter(
      (upgrade) => upgrade.version > from && upgrade.version <= serverVersion,
    );

    for (const upgrade of pending) await upgrade.run();

    this.#version = serverVersion;
    this.#storage.setItem(this.#key, String(serverVersion));

    return { from, to: serverVersion, applied: pending.map((upgrade) => upgrade.version) };
  }

  #read(): number | null {
    const value = this.#storage.getItem(this.#key);
    if (value === null) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
}

/** A `VersionStorage` backed by `localStorage`, or an in-memory map when absent. */
function memory(): VersionStorage {
  const global = globalThis as { localStorage?: VersionStorage };
  if (global.localStorage !== undefined) return global.localStorage;

  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
  };
}
