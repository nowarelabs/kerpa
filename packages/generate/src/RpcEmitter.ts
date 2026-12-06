// One transport-neutral RPC adapter per table.
//
// The class imports no transport module. A project can extend its transport
// base (for example `RpcTarget`) and delegate to this class, or expose the
// instance through `@kerpa/core`'s transport handles. A table without a primary
// key has no queryable adapter, so this emitter returns no file for it.

import { Naming } from "./Naming.js";
import { Paths } from "./Paths.js";
import { TableOperations } from "./TableOperations.js";
import { Emitter } from "./Emitter.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";
import type { TableShape } from "./TableShape.js";

export class RpcEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly shape: TableShape,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    if (!this.shape.supportsQuery) return [];

    const rpc = this.rpcFile(this.shape);
    const servicePath = (file: string) =>
      Paths.relativeSpecifier(rpc, this.serviceFile(this.shape, file));

    const typeNames = [
      "Database",
      "Result",
      ...(this.shape.supportsQuery ? ["Page", "QueryInput"] : []),
    ].sort();
    const typeImport = `import type { ${[...typeNames, "Scope"].sort().join(", ")} } from "${this.config.backendImport}";`;

    const transportImport = `import { RpcTarget } from "capnweb";`;

    const imports = TableOperations.supported(this.shape)
      .map(
        ({ operation, file }) =>
          `import { ${this.shape.prefix}${Naming.pascal(operation)}Service } from "${servicePath(file)}";`,
      )
      .join("\n");

    const tableTypes = [this.shape.rowType];
    if (this.shape.supportsCrud) tableTypes.unshift(this.shape.newRowType, this.shape.patchType);
    tableTypes.sort();
    const typeModule = `import type { ${tableTypes.join(", ")} } from "${servicePath("table.ts")}";`;

    const methods: string[] = [];
    if (this.shape.supportsCrud) {
      methods.push(`  create(input: ${this.shape.newRowType}): Promise<Result<${this.shape.rowType}>> {
    return new ${this.shape.prefix}CreateService(this.#db, this.#scope).call<${this.shape.rowType}>(input);
  }`);
      methods.push(`  read(input: { id: ${this.shape.idType} }): Promise<Result<${this.shape.rowType}>> {
    return new ${this.shape.prefix}ReadService(this.#db, this.#scope).call<${this.shape.rowType}>(input);
  }`);
      methods.push(`  update(input: { id: ${this.shape.idType}; patch: ${this.shape.patchType} }): Promise<Result<${this.shape.rowType}>> {
    return new ${this.shape.prefix}UpdateService(this.#db, this.#scope).call<${this.shape.rowType}>(input);
  }`);
      methods.push(`  upsert(input: ${this.shape.newRowType}): Promise<Result<${this.shape.rowType}>> {
    return new ${this.shape.prefix}UpsertService(this.#db, this.#scope).call<${this.shape.rowType}>(input);
  }`);
      methods.push(`  delete(input: { id: ${this.shape.idType} }): Promise<Result<{ id: ${this.shape.idType}; deleted: boolean }>> {
    return new ${this.shape.prefix}DeleteService(this.#db, this.#scope).call<{ id: ${this.shape.idType}; deleted: boolean }>(input);
  }`);
    }
    if (this.shape.supportsQuery) {
      methods.push(`  findBy(input: {
    column: keyof ${this.shape.rowType} & string;
    value: string | number | null;
  }): Promise<Result<${this.shape.rowType}>> {
    return new ${this.shape.prefix}FindByService(this.#db, this.#scope).call<${this.shape.rowType}>(input);
  }`);
      methods.push(`  query(input: QueryInput<${this.shape.rowType}> = {}): Promise<Result<Page<${this.shape.rowType}>>> {
    return new ${this.shape.prefix}QueryService(this.#db, this.#scope).call<Page<${this.shape.rowType}>>(input);
  }`);
    }

    const content = `${this.banner(`RPC adapter for ${this.shape.table.name}.`)}${transportImport}
${typeImport}
${typeModule}

${imports}

/**
 * ${this.shape.prefix} RPC adapter.
 *
 * Extends \`RpcTarget\` so it can be exposed directly over Cap'n Web. For a
 * different transport, subclass and override the base.
 */
export class ${this.shape.prefix}Rpc extends RpcTarget {
  readonly #db: Database;
  readonly #scope?: Scope | null;

  constructor(db: Database, scope?: Scope | null) {
    super();
    this.#db = db;
    this.#scope = scope;
  }

${methods.join("\n\n")}
}
`;

    return [{ path: rpc, content }];
  }
}
