// The generated Cap'n Web root for a Durable Object application.
//
// Every object name is workspace-scoped (`<workspace>:<identity>`), reads are
// composed from collection pages plus entity states, and operations either use
// the generated entity-first/compensation pattern or delegate to a created-once
// policy module. The transport, workspace key and error boundary are plumbing;
// domain policy stays in `src/policy`.

import { AppShape, type ResolvedOperation, type ResolvedRead } from "./AppShape.js";
import { Emitter } from "./Emitter.js";
import { Naming } from "./Naming.js";
import { Paths } from "./Paths.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";

interface PolicyUse {
  module: string;
  exportName: string;
  kind: "operation" | "transform";
}

export class DurableApiEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly app: AppShape,
  ) {
    super(config);
  }

  /** Modules and exports the API imports. Shared with AppPolicyEmitter. */
  static policyUses(app: AppShape): PolicyUse[] {
    const uses: PolicyUse[] = [];
    const defaultModule = Paths.join(app.policyDir, "app.ts");
    for (const operation of app.operations) {
      if (operation.kind === "custom" || operation.policyModule !== undefined) {
        uses.push({
          module: operation.policyModule ?? defaultModule,
          exportName: operation.policyExport,
          kind: "operation",
        });
      }
    }
    for (const read of app.reads) {
      if (read.transform) {
        uses.push({
          module: defaultModule,
          exportName: `transform${Naming.pascal(read.name)}`,
          kind: "transform",
        });
      }
    }
    return uses;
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

    const entityFields = this.app.entities
      .map((entity) => {
        const getter = entity.getter;
        if (entity.identity === "singleton") {
          return `  #${getter}() {
    return this.#ctx.exports.${entity.className}.getByName(this.#key(${JSON.stringify(entity.singletonName)}));
  }`;
        }
        return `  #${getter}(id: string) {
    return this.#ctx.exports.${entity.className}.getByName(this.#key(id));
  }`;
      })
      .join("\n\n");

    const entitySwitch = this.app.entities
      .map(
        (entity) =>
          `      case ${JSON.stringify(entity.tableName)}:
        return this.#${entity.getter}(${entity.identity === "singleton" ? "" : "id"});`,
      )
      .join("\n");
    const statesSwitch = this.app.entities
      .map(
        (entity) =>
          `      case ${JSON.stringify(entity.tableName)}:
        return (await Promise.all(ids.map((id) => this.#${entity.getter}(${entity.identity === "singleton" ? "" : "id"}).state()))).filter(
          (value: unknown) => value !== null && value !== undefined,
        );`,
      )
      .join("\n");
    const collectionSwitch = this.app.collections
      .map(
        (collection) =>
          `      case ${JSON.stringify(collection.name)}:
        return this.#ctx.exports.${collection.className}.getByName(this.#key(${JSON.stringify(collection.singletonName)}));`,
      )
      .join("\n");

    const reads = this.app.reads.map((read) => this.read(read, aliasFor)).join("\n\n");
    const operations = this.app.operations
      .map((operation) => this.operation(operation, aliasFor))
      .join("\n\n");
    const presenceMethods =
      this.app.presence === undefined
        ? ""
        : `
  async presenceJoin(input: {
    session?: string;
    name?: string;
    color?: string;
    noteId?: string | null;
  }) {
    return guard.settle(async () => {
      const session = String(input?.session ?? "").trim().slice(0, 96);
      if (!session) {
        return Results.fail(
          problems.problem("MISSING_REQUIRED_FIELD", "A session id is required."),
        );
      }
      const name = String(input?.name ?? "").trim().slice(0, 60) || "Web collaborator";
      const color = String(input?.color ?? "").trim().slice(0, 32) || "#0066ff";
      const presence = await this.#presence().join({
        session,
        name,
        color,
        noteId: input?.noteId ?? null,
      });
      return Results.ok(presence);
    });
  }

  async presenceHeartbeat(input: { session?: string; noteId?: string | null }) {
    return guard.settle(async () => {
      const session = String(input?.session ?? "").trim().slice(0, 96);
      if (!session) return Results.ok({ ok: false });
      await this.#presence().heartbeat({ session, noteId: input?.noteId ?? null });
      return Results.ok({ ok: true });
    });
  }

  async presenceLeave(input: { session?: string }) {
    return guard.settle(async () => {
      const session = String(input?.session ?? "").trim().slice(0, 96);
      if (session) await this.#presence().leave(session);
      return Results.ok({ ok: true });
    });
  }

  async presenceList() {
    return guard.settle(async () => Results.ok(await this.#presence().list(Date.now())));
  }
`;
    const stagingMethods =
      this.app.staging === undefined
        ? ""
        : `
  async stagingPage(input?: { limit?: number; offset?: number }) {
    return guard.settle(async () => Results.ok(await this.#staging().page(input)));
  }

  async ackStaged(input?: { ids?: string[]; all?: boolean; now?: number }) {
    return guard.settle(async () => {
      const now = typeof input?.now === "number" ? input.now : Date.now();
      const ids = Array.isArray(input?.ids)
        ? input.ids.filter((id): id is string => typeof id === "string" && id.length > 0)
        : [];
      const all = input?.all === true || (input?.all !== false && ids.length === 0);
      const changed = all
        ? await this.#staging().markAllPulled(now)
        : await this.#staging().markPulled(ids, now);
      return Results.ok({ changed });
    });
  }

  async sunsetStaged(input?: { before?: number }) {
    return guard.settle(async () => {
      const before = Number.isFinite(Number(input?.before)) ? Number(input?.before) : Date.now();
      const removed = await this.#staging().sunset(before);
      return Results.ok({ removed });
    });
  }
`;

    const presenceMethod =
      this.app.presence === undefined
        ? ""
        : `
  #presence() {
    return this.#ctx.exports.${this.app.presence.className}.getByName(this.#key(${JSON.stringify(this.app.presence.singletonName)}));
  }
`;
    const stagingMethod =
      this.app.staging === undefined
        ? ""
        : `
  #staging() {
    return this.#ctx.exports.${this.app.staging.className}.getByName(this.#key(${JSON.stringify(this.app.staging.singletonName)}));
  }
`;

    const content = `${this.banner("The generated Durable Object RPC root. Domain policy lives in src/policy.")}import { RpcTarget } from "capnweb";
import { Guard, ProblemFactory, Results, Workspace, type Result } from "${this.config.backendImport}";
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

/** What a created-once policy module receives from the generated root. */
export interface AppPolicyContext {
  readonly ctx: ExecutionContext;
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
  readonly #ctx: ExecutionContext;
  readonly #workspace: string;

  constructor(ctx: ExecutionContext, workspace = Workspace.fallback) {
    super();
    this.#ctx = ctx;
    this.#workspace = workspace;
  }

  #key(identity: string): string {
    return Workspace.key(this.#workspace, identity);
  }

${entityFields}
${presenceMethod}${stagingMethod}
  #entity(table: string, id: string): any {
    switch (table) {
${entitySwitch}
      default:
        throw new Error(\`Unknown entity \${table}.\`);
    }
  }

  async #states(table: string, ids: readonly string[]): Promise<any[]> {
    switch (table) {
${statesSwitch}
      default:
        throw new Error(\`Unknown entity \${table}.\`);
    }
  }

  #collection(name: string): any {
    switch (name) {
${collectionSwitch}
      default:
        throw new Error(\`Unknown collection \${name}.\`);
    }
  }

  #policyContext(): AppPolicyContext {
    return {
      ctx: this.#ctx,
      workspace: this.#workspace,
      key: (identity) => this.#key(identity),
      now: () => Date.now(),
      clientId,
      entity: (table, id) => this.#entity(table, id),
      collection: (name) => this.#collection(name),
      presence: () => { ${this.app.presence ? "return this.#presence();" : 'throw new Error("Presence is not configured.");'} },
      staging: () => { ${this.app.staging ? "return this.#staging();" : 'throw new Error("Staging is not configured.");'} },
    };
  }
${reads.length > 0 ? `\n${reads}\n` : ""}${operations.length > 0 ? `\n${operations}\n` : ""}${presenceMethods}${stagingMethods}}
`;

    return [{ path: file, content }];
  }

  private read(read: ResolvedRead, aliasFor: (module: string) => string): string {
    const extraLines: string[] = [];
    for (const [key, collectionName] of Object.entries(read.includeCollections)) {
      const collection = this.app.collection(collectionName);
      if (collection.entity !== undefined) {
        extraLines.push(
          `    const ${key}Ids = await this.#collection(${JSON.stringify(collectionName)}).all();`,
          `    result[${JSON.stringify(key)}] = await this.#states(${JSON.stringify(collection.entity)}, ${key}Ids);`,
        );
      } else {
        extraLines.push(
          `    result[${JSON.stringify(key)}] = await this.#collection(${JSON.stringify(collectionName)}).all();`,
        );
      }
    }
    if (read.includePresence) {
      extraLines.push("    result.presence = await this.#presence().list(Date.now());");
    }
    if (read.includeStaging) {
      extraLines.push("    result.staging = await this.#staging().counts();");
    }
    const returnLine = read.transform
      ? `    const transformed = await ${aliasFor(
          Paths.join(this.app.policyDir, "app.ts"),
        )}.transform${Naming.pascal(read.name)}(this.#policyContext(), result);
    return Results.ok(transformed);`
      : "    return Results.ok(result);";

    return `  async ${read.name}(input?: { limit?: number; offset?: number }) {
    return guard.settle(async () => {
      const limit = clampLimit(input?.limit, ${read.limit});
      const offset = clampOffset(input?.offset);
      const page = await this.#collection(${JSON.stringify(read.collection)}).page({ limit, offset });
      const rows = await this.#states(${JSON.stringify(read.entity)}, page.ids);
      const result: Record<string, unknown> = {
        ${Naming.quoteKey(read.rowsKey)}: rows,
        hasMore: page.hasMore,
        nextOffset: page.nextOffset,
        total: page.total,
      };
${extraLines.join("\n")}${extraLines.length > 0 ? "\n" : ""}${returnLine}
    });
  }`;
  }

  private operation(operation: ResolvedOperation, aliasFor: (module: string) => string): string {
    const defaultModule = Paths.join(this.app.policyDir, "app.ts");
    if (operation.kind === "custom" || operation.policyModule !== undefined) {
      const module = operation.policyModule ?? defaultModule;
      return `  async ${operation.name}(input?: unknown) {
    return guard.settle(() => ${aliasFor(module)}.${operation.policyExport}(this.#policyContext(), input));
  }`;
    }

    if (operation.entity === undefined) {
      return `  async ${operation.name}(input?: unknown) {
    return Results.fail(problems.problem("INTERNAL_ERROR", ${JSON.stringify(`Operation ${operation.name} needs an entity or a policy module.`)}));
  }`;
    }

    const entity = this.app.entity(operation.entity);
    const collection = operation.collection === undefined ? undefined : this.app.collection(operation.collection);
    const collectionCall = collection === undefined ? "" : `this.#collection(${JSON.stringify(collection.name)})`;

    if (operation.kind === "toggle") {
      const method = operation.method ?? `toggle${Naming.pascal(operation.name)}`;
      return `  async ${operation.name}(input?: Record<string, unknown>) {
    return guard.settle(async () => {
      const id = String(input?.[${JSON.stringify(operation.idField)}] ?? "");
      const result = await this.#entity(${JSON.stringify(entity.tableName)}, id).${method}();
      return Results.ok(result);
    });
  }`;
    }

    if (operation.kind === "create") {
      const pk = entity.table.primaryKey[0] ?? "id";
      const prefix = operation.idPrefix ?? entity.getter;
      const cleanup = [
        collection === undefined ? "" : `        try { await ${collectionCall}.remove(id); } catch {}`,
        operation.stage === "note" ? "        try { await this.#staging().remove(`note:${id}`); } catch {}" : "",
        `        try { await entity.delete(); } catch {}`,
      ]
        .filter(Boolean)
        .join("\n");
      const links = [
        collection === undefined ? "" : `      await ${collectionCall}.add(id);`,
        operation.stage === "note"
          ? `      await this.#staging().upsert({ id: \`note:\${id}\`, kind: "note", noteId: id, payload: created });`
          : "",
      ]
        .filter(Boolean)
        .join("\n");
      return `  async ${operation.name}(input?: Record<string, unknown>) {
    return guard.settle(async () => {
      const raw = input ?? {};
      const id = clientId(${JSON.stringify(prefix)}, raw[${JSON.stringify(operation.idempotencyField)}]);
      const entity = this.#entity(${JSON.stringify(entity.tableName)}, id);
      const created = await entity.create({ ...raw, ${JSON.stringify(pk)}: id });
      try {
${links}
      } catch (error) {
${operation.compensate ? cleanup : ""}
        throw error;
      }
      return Results.ok(created);
    });
  }`;
    }

    if (operation.kind === "update") {
      const stage =
        operation.stage === "note"
          ? `      await this.#staging().upsert({ id: \`note:\${id}\`, kind: "note", noteId: id, payload: updated });\n`
          : "";
      return `  async ${operation.name}(input?: Record<string, unknown>) {
    return guard.settle(async () => {
      const raw = input ?? {};
      const id = String(raw[${JSON.stringify(operation.idField)}] ?? "");
      if (!id) return Results.fail(problems.notFound(${JSON.stringify(entity.tableName)}));
      const patch = { ...raw };
      delete patch[${JSON.stringify(operation.idField)}];
      const updated = await this.#entity(${JSON.stringify(entity.tableName)}, id).update(patch);
      if (!updated) return Results.fail(problems.notFound(${JSON.stringify(entity.tableName)}));
${stage}      return Results.ok(updated);
    });
  }`;
    }

    if (operation.kind === "delete") {
      const before = [
        operation.stage === "deleted"
          ? `      await this.#staging().stageDeleted(id, { ...before, deletedAt: Date.now() }, { prefix: "note" });`
          : "",
        collection === undefined ? "" : `      await ${collectionCall}.remove(id);`,
        `      await entity.delete();`,
      ]
        .filter(Boolean)
        .join("\n");
      const compensate = [
        collection === undefined ? "" : `          try { await ${collectionCall}.add(id); } catch {}`,
        operation.stage === "deleted"
          ? "          try { await this.#staging().remove(`delete:${id}`); } catch {}"
          : "",
      ]
        .filter(Boolean)
        .join("\n");
      return `  async ${operation.name}(input?: Record<string, unknown>) {
    return guard.settle(async () => {
      const id = String(input?.[${JSON.stringify(operation.idField)}] ?? "");
      const entity = this.#entity(${JSON.stringify(entity.tableName)}, id);
      const before = await entity.state();
      if (!before) {
${collection === undefined ? "" : `        await ${collectionCall}.remove(id);\n`}        return Results.ok({ id, deleted: false });
      }
      try {
${before}
      } catch (error) {
${operation.compensate ? compensate : ""}
        throw error;
      }
      return Results.ok({ id, deleted: true });
    });
  }`;
    }

    return `  async ${operation.name}(input?: unknown) {
    return Results.fail(problems.problem("INTERNAL_ERROR", ${JSON.stringify(`Operation ${operation.name} has unsupported kind ${operation.kind}.`)}));
  }`;
  }
}
