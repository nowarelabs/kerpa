// Generated Durable Object classes.
//
// The class owns the platform lifecycle (constructor, `blockConcurrencyWhile`,
// migration and one-time seed) and delegates storage work to `@kerpa/backend`'s
// `EntityStore`, `CollectionStore`, `PresenceStore` and `StagingStore`.
// Domain-specific methods are forwarded to a created-once policy module.

import { AppShape, type ResolvedCollection, type ResolvedEntity } from "./AppShape.js";
import { Emitter } from "./Emitter.js";
import { MigrationEmitter } from "./MigrationEmitter.js";
import { Naming } from "./Naming.js";
import { Paths } from "./Paths.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";

const UNWRAP = `function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.problem.detail);
  return result.value;
}`;

export class DurableObjectEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly app: AppShape,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    const files: GeneratedFile[] = [];
    for (const entity of this.app.entities) files.push(this.entity(entity));
    for (const group of this.collectionGroups()) files.push(this.collectionClass(group));
    if (this.app.presence !== undefined) files.push(this.presence());
    if (this.app.staging !== undefined) files.push(this.staging());
    return files;
  }

  private entity(entity: ResolvedEntity): GeneratedFile {
    const file = Paths.join(this.config.layout.doDir, `${entity.className}.ts`);
    const migration = MigrationEmitter.relative(file, entity.migrationFile);
    const table = Paths.relativeSpecifier(file, entity.tableImport);
    const planner = Paths.relativeSpecifier(file, this.config.layout.plannerFile);
    const policy = Paths.relativeSpecifier(file, entity.policyFile);
    const idExpression =
      entity.identity === "singleton"
        ? JSON.stringify(entity.singletonName)
        : "Workspace.logicalName(ctx.id.name)";
    const options = [
      "db: this.#db",
      "table",
      "id",
      "planner",
      entity.revisionColumn === undefined
        ? ""
        : `revisionColumn: ${JSON.stringify(entity.revisionColumn)}`,
      entity.updatedAtColumn === undefined
        ? ""
        : `updatedAtColumn: ${JSON.stringify(entity.updatedAtColumn)}`,
    ].filter(Boolean);

    const named = entity.seeds.filter((seed) => seed.name !== undefined);
    const unconditional = entity.seeds.filter((seed) => seed.name === undefined);
    const seedBody = [
      ...unconditional.map(
        (seed, index) =>
          `    unwrap(await this.#store.seed(${literal(seed.rows)}, ${JSON.stringify(`entity:${entity.tableName}:${index}`)}));`,
      ),
      ...(named.length === 0
        ? []
        : [
            `    const named: Record<string, Array<Record<string, unknown>>> = {`,
            ...named.map(
              (seed) =>
                `      ${JSON.stringify(seed.name!)}: ${literal(seed.rows)},`,
            ),
            `    };`,
            `    const rows = named[this.#store.id];`,
            `    if (rows) unwrap(await this.#store.seed(rows, "entity:" + this.#store.id));`,
          ]),
    ];

    const toggles = entity.toggles
      .map(
        (toggle) => `  async ${toggle.method}(): Promise<${entity.shape.rowType} | null> {
    return unwrap(await this.#store.toggle<${entity.shape.rowType}>(${JSON.stringify(toggle.flagColumn)}${
      toggle.countColumn === undefined ? "" : `, ${JSON.stringify(toggle.countColumn)}`
    }));
  }`,
      )
      .join("\n\n");

    const methods = entity.methods
      .map(
        (method) => `  async ${method}(...args: unknown[]): Promise<unknown> {
    return policy.${method}(this.#context(), ...args);
  }`,
      )
      .join("\n\n");

    const policyImport =
      entity.methods.length === 0 ? "" : `import * as policy from ${JSON.stringify(policy)};\n`;
    const typeImport = entity.methods.length === 0 ? "" : "type EntityPolicyContext, ";

    const content = `${this.banner(`Durable Object for ${entity.tableName}.`)}import { DurableObject } from "cloudflare:workers";
import {
  ${typeImport}databaseFor,
  EntityStore,
  migrate,
  Workspace,
  type Database,
  type Result,
} from "${this.config.backendImport}";
import { planner } from ${JSON.stringify(planner)};
import schema from ${JSON.stringify(migration)};
import { table, type ${entity.shape.rowType}, type ${entity.shape.newRowType}, type ${entity.shape.patchType} } from ${JSON.stringify(table)};
${policyImport}
${UNWRAP}

export class ${entity.className} extends DurableObject {
  readonly #db: Database;
  readonly #store: EntityStore;

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    this.#db = databaseFor(ctx);
    const id = ${idExpression};
    this.#store = new EntityStore({
      ${options.join(",\n      ")},
    });
    ctx.blockConcurrencyWhile(async () => {
      await migrate(this.#db, schema);
      await this.#seed();
    });
  }

  async #seed(): Promise<void> {
${seedBody.length === 0 ? "    // No seed rows configured." : seedBody.join("\n")}
  }

${entity.methods.length === 0 ? "" : `  #context(): EntityPolicyContext {
    return {
      db: this.#db,
      table,
      planner,
      store: this.#store,
      id: this.#store.id,
      ctx: this.ctx,
      now: this.#store.now,
    };
  }

`}  async state(): Promise<${entity.shape.rowType} | null> {
    return unwrap(await this.#store.state<${entity.shape.rowType}>());
  }

  async create(input: ${entity.shape.newRowType}): Promise<${entity.shape.rowType}> {
    return unwrap(await this.#store.create<${entity.shape.rowType}>(input, { ignore: true }));
  }

  async update(input: ${entity.shape.patchType}): Promise<${entity.shape.rowType} | null> {
    return unwrap(await this.#store.update<${entity.shape.rowType}>(input));
  }

  async delete(): Promise<${entity.shape.rowType} | null> {
    return unwrap(await this.#store.delete<${entity.shape.rowType}>());
  }
${toggles.length > 0 ? `\n${toggles}\n` : ""}${methods.length > 0 ? `\n${methods}\n` : ""}}
`;
    return { path: file, content };
  }

  private collectionGroups(): Array<{ className: string; collections: ResolvedCollection[] }> {
    const groups = new Map<string, ResolvedCollection[]>();
    for (const collection of this.app.collections) {
      const list = groups.get(collection.className) ?? [];
      list.push(collection);
      groups.set(collection.className, list);
    }
    return [...groups.entries()].map(([className, collections]) => ({ className, collections }));
  }

  private collectionClass(group: {
    className: string;
    collections: ResolvedCollection[];
  }): GeneratedFile {
    const file = Paths.join(this.config.layout.doDir, `${group.className}.ts`);
    const migrations = [...new Set(group.collections.map((collection) => collection.migrationFile))];
    const migrationImports = migrations
      .map(
        (migration, index) =>
          `import schema${index} from ${JSON.stringify(MigrationEmitter.relative(file, migration))};`,
      )
      .join("\n");
    const migrationList = migrations.map((_, index) => `schema${index}`).join(", ");
    const seedEntries = group.collections
      .filter((collection) => collection.seed.length > 0)
      .map(
        (collection) =>
          `  ${JSON.stringify(collection.singletonName)}: ${literal(collection.seed)},`,
      )
      .join("\n");

    const content = `${this.banner(`Ordered id collection object (${group.className}).`)}import { DurableObject } from "cloudflare:workers";
import {
  CollectionStore,
  databaseFor,
  migrateAll,
  Results,
  Workspace,
  type Database,
  type IndexPage,
  type Result,
} from "${this.config.backendImport}";
${migrationImports}

${UNWRAP}

const SEEDS: Record<string, readonly string[]> = {
${seedEntries}
};

export class ${group.className} extends DurableObject {
  readonly #store: CollectionStore;

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    const db: Database = databaseFor(ctx);
    this.#store = new CollectionStore({ db });
    ctx.blockConcurrencyWhile(async () => {
      await migrateAll(db, [${migrationList}]);
      const name = Workspace.logicalName(ctx.id.name);
      const seed = SEEDS[name];
      if (seed) unwrap(await this.#store.seed(seed));
    });
  }

  async page(input?: { limit?: number; offset?: number }): Promise<IndexPage> {
    return unwrap(await this.#store.page(input));
  }

  async all(): Promise<string[]> {
    return unwrap(await this.#store.all());
  }

  async add(itemId: string): Promise<void> {
    unwrap(await this.#store.add(itemId));
  }

  async remove(itemId: string): Promise<boolean> {
    return unwrap(await this.#store.remove(itemId));
  }

  async hide(itemId: string): Promise<boolean> {
    return unwrap(await this.#store.hide(itemId));
  }
}
`;
    return { path: file, content };
  }

  private presence(): GeneratedFile {
    const presence = this.app.presence!;
    const file = Paths.join(this.config.layout.doDir, `${presence.className}.ts`);
    const migration = MigrationEmitter.relative(file, presence.migrationFile);
    const content = `${this.banner("Ephemeral presence leases.")}import { DurableObject } from "cloudflare:workers";
import {
  databaseFor,
  migrate,
  PresenceStore,
  type Database,
  type PresenceState,
  type Result,
} from "${this.config.backendImport}";
import schema from ${JSON.stringify(migration)};

export const PRESENCE_TTL_MS = ${presence.ttlMs};

${UNWRAP}

export class ${presence.className} extends DurableObject {
  readonly #store: PresenceStore;

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    const db: Database = databaseFor(ctx);
    this.#store = new PresenceStore(db, PRESENCE_TTL_MS);
    ctx.blockConcurrencyWhile(async () => {
      await migrate(db, schema);
    });
  }

  async join(input: {
    session: string;
    name: string;
    color: string;
    noteId?: string | null;
    now?: number;
  }): Promise<PresenceState> {
    return unwrap(await this.#store.join(input));
  }

  async heartbeat(input: { session: string; noteId?: string | null; now?: number }): Promise<void> {
    unwrap(await this.#store.heartbeat(input));
  }

  async leave(session: string): Promise<void> {
    unwrap(await this.#store.leave(session));
  }

  async list(now = Date.now()): Promise<PresenceState[]> {
    return unwrap(await this.#store.list(now));
  }
}
`;
    return { path: file, content };
  }

  private staging(): GeneratedFile {
    const staging = this.app.staging!;
    const file = Paths.join(this.config.layout.doDir, `${staging.className}.ts`);
    const migration = MigrationEmitter.relative(file, staging.migrationFile);
    const content = `${this.banner("Durable staging for desktop pull/ack/sunset.")}import { DurableObject } from "cloudflare:workers";
import {
  databaseFor,
  migrate,
  StagingStore,
  type Database,
  type Result,
  type StagingCounts,
  type StagingEntry,
  type StagingPage,
} from "${this.config.backendImport}";
import schema from ${JSON.stringify(migration)};

${UNWRAP}

export class ${staging.className} extends DurableObject {
  readonly #store: StagingStore;

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    const db: Database = databaseFor(ctx);
    this.#store = new StagingStore(db);
    ctx.blockConcurrencyWhile(async () => {
      await migrate(db, schema);
    });
  }

  async upsert(input: {
    id: string;
    kind: string;
    noteId?: string | null;
    payload: unknown;
    now?: number;
  }): Promise<void> {
    unwrap(await this.#store.upsert(input));
  }

  async stageDeleted(
    id: string,
    payload: unknown,
    options?: { prefix?: string; now?: number },
  ): Promise<void> {
    unwrap(await this.#store.stageDeleted(id, payload, options));
  }

  async remove(id: string): Promise<void> {
    unwrap(await this.#store.remove(id));
  }

  async counts(): Promise<StagingCounts> {
    return unwrap(await this.#store.counts());
  }

  async page(input?: { limit?: number; offset?: number }): Promise<StagingPage> {
    return unwrap(await this.#store.page(input));
  }

  async markPulled(ids: readonly string[], now = Date.now()): Promise<number> {
    return unwrap(await this.#store.markPulled(ids, now));
  }

  async markAllPulled(now = Date.now()): Promise<number> {
    return unwrap(await this.#store.markAllPulled(now));
  }

  async sunset(before = Date.now()): Promise<number> {
    return unwrap(await this.#store.sunset(before));
  }
}
`;
    return { path: file, content };
  }
}

function literal(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(literal).join(", ")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .map(([key, item]) => `${Naming.quoteKey(key)}: ${literal(item)}`);
    return `{ ${entries.join(", ")} }`;
  }
  return JSON.stringify(value);
}
