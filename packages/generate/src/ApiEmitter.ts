// The generated API facade.
//
// One getter per queryable table, each backed by its own RPC adapter. The
// private database is kept so a project subclass can hand it to a use case or
// cell without threading it through again.

import { capabilityEntries, type CapabilityEntry } from "./CapabilityEntries.js";
import { Emitter } from "./Emitter.js";
import { Paths } from "./Paths.js";
import type {
  CapabilityDescriptor,
  GeneratedFile,
  QueryDescriptor,
  ResolvedConfig,
} from "./types.js";
import type { TableShape } from "./TableShape.js";

export class ApiEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly shapes: TableShape[],
    private readonly queries: readonly QueryDescriptor[] = config.queries,
    private readonly capabilities: readonly CapabilityDescriptor[] = config.capabilities,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    const active = this.shapes.filter((shape) => shape.supportsQuery);
    this.assertUniqueGetters(active, "API");
    const capabilityEntriesList = capabilityEntries(this.capabilities);
    this.assertCapabilityGetters(active, capabilityEntriesList);

    const imports = active
      .map(
        (shape) =>
          `import { ${shape.prefix}Rpc } from "${Paths.relativeSpecifier(
            this.config.layout.apiFile,
            this.rpcFile(shape),
          )}";`,
      )
      .join("\n");

    const fields = active
      .map((shape) => `  readonly #${shape.getter}: ${shape.prefix}Rpc;`)
      .join("\n");
    const init = active
      .map((shape) => `    this.#${shape.getter} = new ${shape.prefix}Rpc(db, scope);`)
      .join("\n");
    const getters = active
      .map(
        (shape) => `  get ${shape.getter}(): ${shape.prefix}Rpc {
    return this.#${shape.getter};
  }`,
      )
      .join("\n\n");

    const queryGetter =
      this.queries.length > 0 && active.some((shape) => shape.getter === "queries");
    if (queryGetter) {
      throw new Error('The table getter "queries" collides with the generated query use cases.');
    }
    const queryRpcFile = Paths.join(this.config.layout.rpcDir, "queries.generated.ts");
    const queryImport =
      this.queries.length > 0
        ? `import { QueriesRpc } from "${Paths.relativeSpecifier(
            this.config.layout.apiFile,
            queryRpcFile,
          )}";`
        : "";
    const queryField = this.queries.length > 0 ? "  readonly #queries: QueriesRpc;\n" : "";
    const queryInit = this.queries.length > 0 ? "    this.#queries = new QueriesRpc(db);\n" : "";
    const queryAccessor =
      this.queries.length > 0
        ? `  /** Auto-generated query capability, one method per typed SQL query. */
  get queries(): QueriesRpc {
    return this.#queries;
  }

`
        : "";

    const runtime = this.config.capabilityRuntime;
    const capabilityUsesRuntime =
      runtime !== undefined && capabilityEntriesList.some((entry) => entry.usesRuntime);
    const capabilityRpcFile = Paths.join(this.config.layout.rpcDir, "capabilities.generated.ts");
    const capabilityImport =
      capabilityEntriesList.length > 0
        ? capabilityEntriesList
            .map(
              (entry) =>
                `import { ${entry.rpcClass} } from "${Paths.relativeSpecifier(
                  this.config.layout.apiFile,
                  capabilityRpcFile,
                )}";`,
            )
            .join("\n")
        : "";
    const runtimeImport = !capabilityUsesRuntime
      ? ""
      : `import type { ${runtime.name} } from "${Paths.relativeSpecifier(
          this.config.layout.apiFile,
          runtime.module,
        )}";\n`;
    const capabilityFields = capabilityEntriesList
      .map((entry) => `  readonly #${entry.getter}: ${entry.rpcClass};`)
      .join("\n");
    const capabilityInit = capabilityEntriesList
      .map(
        (entry) =>
          `    this.#${entry.getter} = new ${entry.rpcClass}(${
            capabilityUsesRuntime && entry.usesRuntime ? "db, runtime" : "db"
          });`,
      )
      .join("\n");
    const capabilityGetters = capabilityEntriesList
      .map(
        (entry) => `  get ${entry.getter}(): ${entry.rpcClass} {
    return this.#${entry.getter};
  }`,
      )
      .join("\n\n");
    const constructorParameters = capabilityUsesRuntime
      ? `db: Database, runtime: ${runtime!.name}, scope?: Scope | null`
      : "db: Database, scope?: Scope | null";
    const importsAll = [imports, queryImport, capabilityImport]
      .filter((line) => line.length > 0)
      .join("\n");
    const fieldsAll = [fields, queryField, capabilityFields]
      .filter((line) => line.length > 0)
      .join("\n");
    const initAll = [init, queryInit, capabilityInit]
      .filter((line) => line.length > 0)
      .join("\n");
    const gettersAll = [getters, queryAccessor.trimEnd(), capabilityGetters]
      .filter((line) => line.length > 0)
      .join("\n\n");

    const content = `${this.banner("The generated table facade. Extend it in api.ts; never edit it.")}import { RpcTarget } from "capnweb";
import type { Database, Scope } from "${this.config.backendImport}";
${runtimeImport}${importsAll.length > 0 ? `${importsAll}\n` : ""}
/**
 * One getter per table and capability, each backed by its own RPC adapter.
 *
 * The private database is kept so a project subclass can pass it to a use case
 * or cell without threading it through again.
 */
export class GeneratedApi extends RpcTarget {
  readonly #db: Database;
${fieldsAll.length > 0 ? `${fieldsAll}\n` : ""}
  constructor(${constructorParameters}) {
    super();
    this.#db = db;
${initAll.length > 0 ? `${initAll}\n` : ""}  }

  /** The database, for a subclass that adds use-case or cell getters. */
  protected get db(): Database {
    return this.#db;
  }
${gettersAll.length > 0 ? `\n${gettersAll}\n` : ""}}
`;

    return [{ path: this.config.layout.apiFile, content }];
  }

  private assertCapabilityGetters(
    shapes: readonly TableShape[],
    capabilities: readonly CapabilityEntry[],
  ): void {
    const getters = new Set(shapes.map((shape) => shape.getter));
    if (this.queries.length > 0) getters.add("queries");
    getters.add("db");

    for (const capability of capabilities) {
      if (getters.has(capability.getter)) {
        throw new Error(
          `The capability getter "${capability.getter}" collides with a table, query or reserved API member.`,
        );
      }
      getters.add(capability.getter);
    }
  }
}
