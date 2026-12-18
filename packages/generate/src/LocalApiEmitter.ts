// The generated Cap'n Web root for a local SQLite application.
//
// The desktop target has one database instead of a Durable Object per entity.
// This root keeps the same declarative reads, operations and policy seams as
// the Durable Object target, backed by `EntityStore` over the single local
// database.

import { AppShape, type ResolvedOperation, type ResolvedRead } from "./AppShape.js";
import { DurableApiEmitter } from "./DurableApiEmitter.js";
import { Emitter } from "./Emitter.js";
import { Naming } from "./Naming.js";
import { Paths } from "./Paths.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";

const UNWRAP = `function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.problem.detail);
  return result.value;
}`;

export class LocalApiEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly app: AppShape,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    const file = this.config.layout.appApiFile;
    const uses = DurableApiEmitter.policyUses(this.app);
    const moduleAliases = new Map<string, string>();
    for (const use of uses) {
      if (!moduleAliases.has(use.module)) {
        moduleAliases.set(use.module, moduleAliases.size === 0 ? "policy" : `policy${moduleAliases.size}`);
      }
    }
    const policyImports = [...moduleAliases.entries()]
      .map(
        ([module, alias]) =>
          `import * as ${alias} from ${JSON.stringify(Paths.relativeSpecifier(file, module))};`,
      )
      .join("\n");
    const aliasFor = (module: string): string => moduleAliases.get(module)!;

    const tableImports = this.app.entities
      .map((entity) => {
        const specifier = Paths.relativeSpecifier(file, entity.tableImport);
        return `import { table as ${entity.getter}Table, type ${entity.shape.rowType} } from ${JSON.stringify(specifier)};`;
      })
      .join("\n");
    const planner = Paths.relativeSpecifier(file, this.config.layout.plannerFile);

    const entityFactories = this.app.entities
      .map((entity) => {
        const options = [
          "db: this.#db",
          `table: ${entity.getter}Table`,
          "id",
          "planner",
          entity.revisionColumn === undefined
            ? ""
            : `revisionColumn: ${JSON.stringify(entity.revisionColumn)}`,
          entity.updatedAtColumn === undefined
            ? ""
            : `updatedAtColumn: ${JSON.stringify(entity.updatedAtColumn)}`,
        ].filter(Boolean);
        const toggles = entity.toggles
          .map(
            (toggle) => `      ${toggle.method}: async () => unwrap(await store.toggle<${entity.shape.rowType}>(${JSON.stringify(toggle.flagColumn)}${
              toggle.countColumn === undefined ? "" : `, ${JSON.stringify(toggle.countColumn)}`
            })),`,
          )
          .join("\n");
        return `  #${entity.getter}(id: string) {
    const store = new EntityStore({
      ${options.join(",\n      ")},
    });
    return {
      id,
      store,
      state: async () => unwrap(await store.state<${entity.shape.rowType}>()),
      create: async (input: unknown) => unwrap(await store.create<${entity.shape.rowType}>(input, { ignore: true })),
      update: async (patch: unknown) => unwrap(await store.update<${entity.shape.rowType}>(patch)),
      delete: async () => unwrap(await store.delete<${entity.shape.rowType}>()),
      toggle: async (flag: string, count?: string) => unwrap(await store.toggle<${entity.shape.rowType}>(flag, count)),
${toggles.length > 0 ? `${toggles}\n` : ""}    };
  }`;
      })
      .join("\n\n");

    const entitySwitch = this.app.entities
      .map(
        (entity) =>
          `      case ${JSON.stringify(entity.tableName)}:
        return this.#${entity.getter}(id);`,
      )
      .join("\n");

    const seedEntries = this.app.entities
      .flatMap((entity) => {
        const seeds = [
          ...entity.seeds.filter((seed) => seed.name === undefined),
          ...entity.seeds.filter((seed) => seed.name !== undefined),
        ];
        return seeds.map(
          (seed, index) =>
            `      const seeded${Naming.pascal(entity.getter)}${index} = await new EntityStore({ db: this.#db, table: ${entity.getter}Table, id: "", planner }).seed(${literal(seed.rows)}, ${JSON.stringify(`local:${entity.tableName}:${index}`)});\n      if (!seeded${Naming.pascal(entity.getter)}${index}.ok) return seeded${Naming.pascal(entity.getter)}${index};`,
        );
      })
      .join("\n");

    const reads = this.app.reads.map((read) => this.read(read, aliasFor)).join("\n\n");
    const operations = this.app.operations
      .map((operation) => this.operation(operation, aliasFor))
      .join("\n\n");

    const content = `${this.banner("The generated local SQLite RPC root. Domain policy lives in src/policy.")}import { RpcTarget } from "capnweb";
import {
  EntityStore,
  Guard,
  ProblemFactory,
  Results,
  RowDecoder,
  TableCodecs,
  type Database,
  type Result,
} from "${this.config.backendImport}";
import { planner } from ${JSON.stringify(planner)};
${tableImports}
${policyImports}

const guard = Guard.standard;
const problems = ProblemFactory.standard;

function clientId(prefix: string, raw: unknown): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (value.startsWith(\`\${prefix}-\`) && value.length <= 96 && /^[a-zA-Z0-9_-]+$/.test(value)) {
    return value;
  }
  return \`\${prefix}-\${crypto.randomUUID()}\`;
}

function clampLimit(value: unknown, fallback: number): number {
  const limit = Number(value);
  if (!Number.isFinite(limit)) return fallback;
  return Math.min(100, Math.max(1, Math.trunc(limit)));
}

function clampOffset(value: unknown): number {
  const offset = Number(value);
  if (!Number.isFinite(offset)) return 0;
  return Math.max(0, Math.trunc(offset));
}

${UNWRAP}

/** What a created-once policy module receives from the generated root. */
export interface AppPolicyContext {
  readonly db: Database;
  readonly workspace: string;
  key(identity: string): string;
  now(): number;
  clientId(prefix: string, raw: unknown): string;
  entity(table: string, id: string): any;
  collection(name: string): any;
  presence(): any;
  staging(): any;
}

export class GeneratedApi extends RpcTarget {
  readonly #db: Database;
  readonly #ready: Promise<Result<void>>;

  constructor(db: Database) {
    super();
    this.#db = db;
    this.#ready = this.#seed();
  }

  async #seed(): Promise<Result<void>> {
${seedEntries.length === 0 ? "    // No seed rows configured." : seedEntries}
    return Results.ok(undefined);
  }

  #entity(table: string, id: string): any {
    switch (table) {
${entitySwitch}
      default:
        throw new Error(\`Unknown entity \${table}.\`);
    }
  }

  #policyContext(): AppPolicyContext {
    return {
      db: this.#db,
      workspace: "local",
      key: (identity) => identity,
      now: () => Date.now(),
      clientId,
      entity: (table, id) => this.#entity(table, id),
      collection: () => { throw new Error("Collections are not configured on the local-sqlite target."); },
      presence: () => { throw new Error("Presence is not configured on the local-sqlite target."); },
      staging: () => { throw new Error("Staging is not configured on the local-sqlite target."); },
    };
  }

${entityFactories}
${reads.length > 0 ? `\n${reads}\n` : ""}${operations.length > 0 ? `\n${operations}\n` : ""}}
`;

    return [{ path: file, content }];
  }

  private read(read: ResolvedRead, aliasFor: (module: string) => string): string {
    const entity = this.app.entity(read.entity);
    const orderBy =
      read.orderBy === undefined ? "undefined" : literal(read.orderBy);
    const where = read.where === undefined ? "{}" : literal(read.where);
    const returnLine = read.transform
      ? `    const transformed = await ${aliasFor(
          Paths.join(this.app.policyDir, "app.ts"),
        )}.transform${Naming.pascal(read.name)}(this.#policyContext(), result);
    return Results.ok(transformed);`
      : "    return Results.ok(result);";

    return `  async ${read.name}(input?: { limit?: number; offset?: number }) {
    return guard.settle(async () => {
      const ready = await this.#ready;
      if (!ready.ok) return ready;
      const limit = clampLimit(input?.limit, ${read.limit});
      const offset = clampOffset(input?.offset);
      const plan = planner.queryPlans(${entity.getter}Table, {
        where: ${where},
        orderBy: ${orderBy},
        limit,
        offset,
      });
      if (!plan.ok) return plan;
      const batch = await this.#db.batch([
        { sql: plan.value.countSql, args: plan.value.countArgs },
        { sql: plan.value.selectSql, args: plan.value.selectArgs },
      ]);
      if (!batch.ok) return batch;
      const count = RowDecoder.first<{ total: number }>(batch.value[0]!);
      const rows = RowDecoder.all<Record<string, unknown>>(batch.value[1]!).map((row) =>
        TableCodecs.decodeRow<${entity.shape.rowType}>(${entity.getter}Table, row),
      );
      const total = Number(count?.total ?? 0);
      const result: Record<string, unknown> = {
        ${Naming.quoteKey(read.rowsKey)}: rows,
        hasMore: offset + rows.length < total,
        nextOffset: offset + rows.length,
        total,
      };
${returnLine}
    });
  }`;
  }

  private operation(operation: ResolvedOperation, aliasFor: (module: string) => string): string {
    const defaultModule = Paths.join(this.app.policyDir, "app.ts");
    if (operation.kind === "custom" || operation.policyModule !== undefined) {
      const module = operation.policyModule ?? defaultModule;
      return `  async ${operation.name}(input?: unknown) {
    return guard.settle(async () => {
      const ready = await this.#ready;
      if (!ready.ok) return ready;
      return ${aliasFor(module)}.${operation.policyExport}(this.#policyContext(), input);
    });
  }`;
    }

    if (operation.entity === undefined) {
      return `  async ${operation.name}(input?: unknown) {
    return Results.fail(problems.problem("INTERNAL_ERROR", ${JSON.stringify(`Operation ${operation.name} needs an entity or a policy module.`)}));
  }`;
    }

    const entity = this.app.entity(operation.entity);

    if (operation.kind === "toggle") {
      const method = operation.method ?? `toggle${Naming.pascal(operation.name)}`;
      return `  async ${operation.name}(input?: Record<string, unknown>) {
    return guard.settle(async () => {
      const ready = await this.#ready;
      if (!ready.ok) return ready;
      const id = String(input?.[${JSON.stringify(operation.idField)}] ?? "");
      const result = await this.#${entity.getter}(id).${method}();
      return Results.ok(result);
    });
  }`;
    }

    if (operation.kind === "create") {
      const pk = entity.table.primaryKey[0] ?? "id";
      const prefix = operation.idPrefix ?? entity.getter;
      return `  async ${operation.name}(input?: Record<string, unknown>) {
    return guard.settle(async () => {
      const ready = await this.#ready;
      if (!ready.ok) return ready;
      const raw = input ?? {};
      const id = clientId(${JSON.stringify(prefix)}, raw[${JSON.stringify(operation.idempotencyField)}]);
      const entity = this.#${entity.getter}(id);
      const created = await entity.create({ ...raw, ${JSON.stringify(pk)}: id });
      return Results.ok(created);
    });
  }`;
    }

    if (operation.kind === "update") {
      return `  async ${operation.name}(input?: Record<string, unknown>) {
    return guard.settle(async () => {
      const ready = await this.#ready;
      if (!ready.ok) return ready;
      const raw = input ?? {};
      const id = String(raw[${JSON.stringify(operation.idField)}] ?? "");
      if (!id) return Results.fail(problems.notFound(${JSON.stringify(entity.tableName)}));
      const patch = { ...raw };
      delete patch[${JSON.stringify(operation.idField)}];
      const updated = await this.#${entity.getter}(id).update(patch);
      if (!updated) return Results.fail(problems.notFound(${JSON.stringify(entity.tableName)}));
      return Results.ok(updated);
    });
  }`;
    }

    if (operation.kind === "delete") {
      return `  async ${operation.name}(input?: Record<string, unknown>) {
    return guard.settle(async () => {
      const ready = await this.#ready;
      if (!ready.ok) return ready;
      const id = String(input?.[${JSON.stringify(operation.idField)}] ?? "");
      const entity = this.#${entity.getter}(id);
      const before = await entity.state();
      if (!before) return Results.ok({ id, deleted: false });
      await entity.delete();
      return Results.ok({ id, deleted: true });
    });
  }`;
    }

    return `  async ${operation.name}(input?: unknown) {
    return Results.fail(problems.problem("INTERNAL_ERROR", ${JSON.stringify(`Operation ${operation.name} has unsupported kind ${operation.kind}.`)}));
  }`;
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
