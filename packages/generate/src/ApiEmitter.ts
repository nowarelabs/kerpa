// The generated API facade.
//
// One getter per queryable table, each backed by its own RPC adapter. The
// private database is kept so a project subclass can hand it to a use case or
// cell without threading it through again.

import { Emitter } from "./Emitter.js";
import { Paths } from "./Paths.js";
import type { GeneratedFile, QueryDescriptor, ResolvedConfig } from "./types.js";
import type { TableShape } from "./TableShape.js";

export class ApiEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly shapes: TableShape[],
    private readonly queries: readonly QueryDescriptor[] = config.queries,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    const active = this.shapes.filter((shape) => shape.supportsQuery);
    this.assertUniqueGetters(active, "API");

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
      .map((shape) => `    this.#${shape.getter} = new ${shape.prefix}Rpc(db);`)
      .join("\n");
    const getters = active
      .map(
        (shape) => `  get ${shape.getter}(): ${shape.prefix}Rpc {
    return this.#${shape.getter};
  }`,
      )
      .join("\n\n");

    const queryGetter = this.queries.length > 0 && active.some((shape) => shape.getter === "queries");
    if (queryGetter) {
      throw new Error('The table getter "queries" collides with the generated query use cases.');
    }
    const queryUseCasesFile = Paths.join(this.config.layout.useCasesDir, "queries.generated.ts");
    const queryImport =
      this.queries.length > 0
        ? `import { GeneratedQueries } from "${Paths.relativeSpecifier(
            this.config.layout.apiFile,
            queryUseCasesFile,
          )}";`
        : "";
    const queryField = this.queries.length > 0 ? "  readonly #queries: GeneratedQueries;\n" : "";
    const queryInit =
      this.queries.length > 0 ? "    this.#queries = new GeneratedQueries(db);\n" : "";
    const queryAccessor =
      this.queries.length > 0
        ? `  /** Auto-generated use cases, one method per typed SQL query. */
  get queries(): GeneratedQueries {
    return this.#queries;
  }

`
        : "";

    const content = `${this.banner("The generated table facade. Extend it in api.ts; never edit it.")}import { RpcTarget } from "capnweb";
import type { Database } from "${this.config.backendImport}";
${imports.length > 0 ? `${imports}\n` : ""}${queryImport.length > 0 ? `${queryImport}\n` : ""}
/**
 * One getter per table, each backed by its own RPC adapter.
 *
 * The private database is kept so a project subclass can pass it to a use case
 * or cell without threading it through again.
 */
export class GeneratedApi extends RpcTarget {
  readonly #db: Database;
${fields.length > 0 ? `${fields}\n` : ""}${queryField}
  constructor(db: Database) {
    super();
    this.#db = db;
${init.length > 0 ? `${init}\n` : ""}${queryInit}  }

  /** The database, for a subclass that adds use-case or cell getters. */
  protected get db(): Database {
    return this.#db;
  }
${getters.length > 0 ? `\n${getters}\n` : ""}${queryAccessor.length > 0 ? `\n${queryAccessor}` : ""}}
`;

    return [{ path: this.config.layout.apiFile, content }];
  }
}
