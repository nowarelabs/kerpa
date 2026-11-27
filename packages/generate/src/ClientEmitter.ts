// The generated typed client.
//
// One class per queryable table, all sharing a single invoker. The invoker is a
// one-method interface, so `@kerpa/rpc`'s `RpcClient` satisfies it structurally
// and an HTTP or in-process double can too. Paths default to
// `"<table>.<operation>"`; `clientPrefix` and `ClientOptions.prefix` mount the
// whole client under a dotted prefix.
//
// Envelope decoding belongs to the invoker, so a method returns the row, page
// or delete result itself and a refused envelope has already become a
// `BackendError`.

import { GenerateError } from "./GenerateError.js";
import { Paths } from "./Paths.js";
import { TableOperations } from "./TableOperations.js";
import { Emitter } from "./Emitter.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";
import type { TableShape } from "./TableShape.js";

const RESERVED = new Set(["constructor", "invoker", "paths", "prototype", "__proto__"]);

const RESERVED_CLASSES = new Set([
  "ClientCallOptions",
  "ClientInvoker",
  "ClientOptions",
  "ClientPaths",
  "GeneratedClient",
]);

export class ClientEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly shapes: TableShape[],
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    const active = this.shapes.filter((shape) => shape.supportsQuery);
    this.assertUniqueGetters(active, "client");
    this.assertReserved(active);

    const typeImports = active
      .map((shape) => this.tableTypes(shape))
      .filter((line) => line !== "")
      .join("\n");

    const backendImport =
      active.length === 0
        ? ""
        : `import type { Page, QueryInput } from ${JSON.stringify(this.config.backendImport)};\n\n`;

    const classes = active.map((shape) => this.clientClass(shape)).join("\n");
    const fields = active
      .map((shape) => `  readonly #${shape.getter}: ${shape.prefix}Client;`)
      .join("\n");
    const init = active
      .map(
        (shape) => `    this.#${shape.getter} = new ${shape.prefix}Client(invoker, this.#paths);`,
      )
      .join("\n");
    const getters = active
      .map(
        (shape) => `  get ${shape.getter}(): ${shape.prefix}Client {
    return this.#${shape.getter};
  }`,
      )
      .join("\n\n");

    const content = `${this.banner("The generated typed client. Extend it in client.ts; never edit it.")}${backendImport}${typeImports.length > 0 ? `${typeImports}\n` : ""}
/** Per-call options forwarded to the invoker. */
export interface ClientCallOptions {
  /** Cancel this call. */
  readonly signal?: AbortSignal;
  /** Per-call timeout in milliseconds. */
  readonly timeoutMs?: number;
  /** Retry a transport failure. Enable for reads, not writes. */
  readonly retry?: boolean;
  /** Stable key for a write that may be delivered more than once. */
  readonly idempotencyKey?: string;
}

/**
 * The only method the generated client needs.
 *
 * \`@kerpa/rpc\`'s \`RpcClient\` satisfies this structurally: it decodes an
 * envelope into a value, throws \`BackendError\` for a refused envelope and
 * throws a transport error when no session can deliver the call.
 */
export interface ClientInvoker {
  call<T>(path: string, input?: unknown, options?: ClientCallOptions): Promise<T>;
}

export interface ClientOptions {
  /** Dotted path prefix, for a backend mounted below the session root. */
  readonly prefix?: string;
}

/** Builds the dotted path for one table operation. */
export class ClientPaths {
  readonly prefix: string;

  constructor(prefix = "") {
    const trimmed = prefix.trim().replace(/\\.+$/, "");
    this.prefix = trimmed === "" ? "" : \`\${trimmed}.\`;
  }

  path(table: string, operation: string): string {
    return \`\${this.prefix}\${table}.\${operation}\`;
  }
}

${classes}
/**
 * One getter per queryable table, all sharing one invoker.
 *
 * The invoker is exposed so a project subclass can add use-case or cell calls
 * without opening a second session.
 */
export class GeneratedClient {
  readonly #invoker: ClientInvoker;
  readonly #paths: ClientPaths;
${fields.length > 0 ? `${fields}\n` : ""}
  constructor(invoker: ClientInvoker, options: ClientOptions = {}) {
    this.#invoker = invoker;
    this.#paths = new ClientPaths(options.prefix ?? ${JSON.stringify(this.config.clientPrefix)});
${init.length > 0 ? `${init}\n` : ""}  }

  get invoker(): ClientInvoker {
    return this.#invoker;
  }

  get paths(): ClientPaths {
    return this.#paths;
  }
${getters.length > 0 ? `\n${getters}\n` : ""}}
`;

    return [{ path: this.config.layout.clientFile, content }];
  }

  private tableTypes(shape: TableShape): string {
    const types = [shape.rowType];
    if (shape.supportsCrud) types.unshift(shape.newRowType, shape.patchType);
    types.sort();

    const file = Paths.relativeSpecifier(this.config.layout.clientFile, this.tableFile(shape));
    return `import type { ${types.join(", ")} } from ${JSON.stringify(file)};`;
  }

  private clientClass(shape: TableShape): string {
    const methods: string[] = [];
    const row = shape.rowType;
    const call = (operation: string, args: string, result: string): string =>
      `  ${operation}(${args}, options?: ClientCallOptions): Promise<${result}> {
    return this.#invoker.call<${result}>(
      this.#paths.path(${JSON.stringify(shape.table.name)}, ${JSON.stringify(operation)}),
      input,
      options,
    );
  }`;

    if (shape.supportsCrud) {
      methods.push(call("create", `input: ${shape.newRowType}`, row));
      methods.push(call("read", `input: { id: ${shape.idType} }`, row));
      methods.push(
        call("update", `input: { id: ${shape.idType}; patch: ${shape.patchType} }`, row),
      );
      methods.push(call("upsert", `input: ${shape.newRowType}`, row));
      methods.push(
        call(
          "delete",
          `input: { id: ${shape.idType} }`,
          `{ id: ${shape.idType}; deleted: boolean }`,
        ),
      );
    }
    if (shape.supportsQuery) {
      methods.push(
        call(
          "findBy",
          `input: { column: keyof ${row} & string; value: string | number | null }`,
          row,
        ),
      );
      methods.push(call("query", `input: QueryInput<${row}> = {}`, `Page<${row}>`));
    }

    return `
/**
 * ${shape.prefix} calls over the shared invoker.
 *
 * Operations: ${TableOperations.names(shape).join(", ")}.
 */
export class ${shape.prefix}Client {
  readonly #invoker: ClientInvoker;
  readonly #paths: ClientPaths;

  constructor(invoker: ClientInvoker, paths: ClientPaths = new ClientPaths()) {
    this.#invoker = invoker;
    this.#paths = paths;
  }

${methods.join("\n\n")}
}
`;
  }

  private assertReserved(shapes: readonly TableShape[]): void {
    for (const shape of shapes) {
      if (RESERVED.has(shape.getter)) {
        throw new GenerateError(
          "CLIENT_GETTER_COLLISION",
          `Table ${shape.table.name} produces the reserved client getter "${shape.getter}".`,
        );
      }
      if (RESERVED_CLASSES.has(`${shape.prefix}Client`)) {
        throw new GenerateError(
          "CLIENT_CLASS_COLLISION",
          `Table ${shape.table.name} produces the reserved client class "${shape.prefix}Client".`,
        );
      }
    }
  }
}
