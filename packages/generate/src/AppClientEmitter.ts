// The generated typed client for the declarative app API.
//
// Reads and idempotent writes default to retry; toggles and custom writes do
// not. Creates pass the client-supplied id as `idempotencyKey` so a retried
// call is recognized by the invoker and the server.

import { AppShape, type ResolvedOperation, type ResolvedRead } from "./AppShape.js";
import { Emitter } from "./Emitter.js";
import { Naming } from "./Naming.js";
import { Paths } from "./Paths.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";

export class AppClientEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly app: AppShape,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    const file = this.config.layout.appClientFile;
    const rowImports = this.app.entities
      .map((entity) => {
        const specifier = Paths.relativeSpecifier(file, entity.tableImport);
        return `import type { ${entity.shape.rowType} } from ${JSON.stringify(specifier)};`;
      })
      .join("\n");

    const presenceMethods = this.presenceMethods();
    const stagingMethods = this.stagingMethods();
    const readInterfaces: string[] = [];
    const methods = [
      ...this.app.reads.map((read) => this.read(read, readInterfaces)),
      ...this.app.operations.map((operation) => this.operation(operation)),
      ...presenceMethods,
      ...stagingMethods,
    ].join("\n\n");
    const interfaces = readInterfaces.join("\n\n");

    const content = `${this.banner("Generated app client. Extend it in client.app.ts; never edit it.")}${rowImports.length > 0 ? `${rowImports}\n` : ""}${interfaces.length > 0 ? `${interfaces}\n\n` : ""}/** Per-call options forwarded to the invoker. */
export interface AppCallOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly retry?: boolean;
  readonly idempotencyKey?: string;
}

/** The only method the generated app client needs. */
export interface AppInvoker {
  call<T>(path: string, input?: unknown, options?: AppCallOptions): Promise<T>;
}

/** Builds the dotted path for an app operation. */
export class AppClientPaths {
  readonly prefix: string;

  constructor(prefix = ${JSON.stringify(this.config.clientPrefix)}) {
    const trimmed = prefix.trim().replace(/\\.+$/, "");
    this.prefix = trimmed === "" ? "" : \`\${trimmed}.\`;
  }

  path(value: string): string {
    return \`\${this.prefix}\${value}\`;
  }
}

/** Generated calls for the declarative app surface. */
export class GeneratedAppClient {
  readonly #invoker: AppInvoker;
  readonly #paths: AppClientPaths;

  constructor(invoker: AppInvoker, options: { prefix?: string } = {}) {
    this.#invoker = invoker;
    this.#paths = new AppClientPaths(options.prefix ?? ${JSON.stringify(this.config.clientPrefix)});
  }

  get invoker(): AppInvoker {
    return this.#invoker;
  }

  get paths(): AppClientPaths {
    return this.#paths;
  }

${methods}
}
`;
    return [{ path: file, content }];
  }

  private read(read: ResolvedRead, interfaces: string[]): string {
    const entity = this.app.entity(read.entity);
    const extras: string[] = [];
    for (const [key, collectionName] of Object.entries(read.includeCollections)) {
      const collection = this.app.collection(collectionName);
      if (collection.entity !== undefined) {
        const type = this.app.entity(collection.entity).shape.rowType;
        extras.push(`  ${Naming.quoteKey(key)}: ${type}[];`);
      } else {
        extras.push(`  ${Naming.quoteKey(key)}: string[];`);
      }
    }
    if (read.includePresence) extras.push("  presence: unknown[];");
    if (read.includeStaging) {
      extras.push("  staging: { pending: number; pulled: number; total: number };");
    }
    const typeName = `AppRead${Naming.pascal(read.name)}Result`;
    interfaces.push(
      `export interface ${typeName} {\n  ${Naming.quoteKey(read.rowsKey)}: ${entity.shape.rowType}[];\n  hasMore: boolean;\n  nextOffset: number;\n  total: number;\n${extras.join("\n")}${extras.length > 0 ? "\n" : ""}}`,
    );
    return `  async ${read.name}(
    input?: { limit?: number; offset?: number },
    options?: AppCallOptions,
  ): Promise<${typeName}> {
    return this.#invoker.call<${typeName}>(
      this.#paths.path(${JSON.stringify(read.path)}),
      input,
      { retry: ${read.retry}, ...options },
    );
  }`;
  }

  private operation(operation: ResolvedOperation): string {
    const retry = operation.retry;
    if (operation.entity === undefined) {
      return `  async ${operation.name}(
    input?: Record<string, unknown>,
    options?: AppCallOptions,
  ): Promise<unknown> {
    return this.#invoker.call<unknown>(
      this.#paths.path(${JSON.stringify(operation.path)}),
      input,
      { retry: ${retry}, ...options },
    );
  }`;
    }
    const entity = this.app.entity(operation.entity);
    if (operation.kind === "delete") {
      return `  async ${operation.name}(
    input: Record<string, unknown>,
    options?: AppCallOptions,
  ): Promise<{ id: string; deleted: boolean }> {
    return this.#invoker.call<{ id: string; deleted: boolean }>(
      this.#paths.path(${JSON.stringify(operation.path)}),
      input,
      { retry: ${retry}, ...options },
    );
  }`;
    }
    const result = operation.kind === "toggle" || operation.kind === "update"
      ? `${entity.shape.rowType} | null`
      : entity.shape.rowType;
    const idempotent = operation.kind === "create" || operation.idempotencyField !== "id";
    const keyLine =
      operation.kind === "create"
        ? `    const idempotencyKey = typeof input?.[${JSON.stringify(operation.idempotencyField)}] === "string" ? String(input[${JSON.stringify(operation.idempotencyField)}]) : undefined;\n`
        : "";
    const keyOption = operation.kind === "create" ? "idempotencyKey, " : "";
    return `  async ${operation.name}(
    input: Record<string, unknown>${operation.kind === "create" ? " = {}" : ""},
    options?: AppCallOptions,
  ): Promise<${result}> {
${keyLine}    return this.#invoker.call<${result}>(
      this.#paths.path(${JSON.stringify(operation.path)}),
      input,
      { retry: ${retry}, ${keyOption}...options },
    );
  }`;
  }

  private presenceMethods(): string[] {
    if (this.app.presence === undefined) return [];
    return [
      `  async presenceJoin(input: Record<string, unknown>, options?: AppCallOptions): Promise<unknown> {
    return this.#invoker.call<unknown>(this.#paths.path("presence.join"), input, { retry: true, ...options });
  }`,
      `  async presenceHeartbeat(input: Record<string, unknown>, options?: AppCallOptions): Promise<void> {
    await this.#invoker.call<unknown>(this.#paths.path("presence.heartbeat"), input, { retry: true, ...options });
  }`,
      `  async presenceLeave(input: Record<string, unknown>, options?: AppCallOptions): Promise<void> {
    await this.#invoker.call<unknown>(this.#paths.path("presence.leave"), input, { retry: true, ...options });
  }`,
      `  async presenceList(options?: AppCallOptions): Promise<unknown[]> {
    return this.#invoker.call<unknown[]>(this.#paths.path("presence.list"), undefined, { retry: true, ...options });
  }`,
    ];
  }

  private stagingMethods(): string[] {
    if (this.app.staging === undefined) return [];
    return [
      `  async stagingPage(input?: { limit?: number; offset?: number }, options?: AppCallOptions): Promise<unknown> {
    return this.#invoker.call<unknown>(this.#paths.path("staging.page"), input, { retry: true, ...options });
  }`,
      `  async ackStaged(input?: Record<string, unknown>, options?: AppCallOptions): Promise<unknown> {
    return this.#invoker.call<unknown>(this.#paths.path("staging.ack"), input, { retry: true, ...options });
  }`,
      `  async sunsetStaged(input?: Record<string, unknown>, options?: AppCallOptions): Promise<unknown> {
    return this.#invoker.call<unknown>(this.#paths.path("staging.sunset"), input, { retry: true, ...options });
  }`,
    ];
  }
}
