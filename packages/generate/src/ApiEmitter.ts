// The generated API facade.
//
// One getter per queryable table, each backed by its own RPC adapter. The
// private database is kept so a project subclass can hand it to a use case or
// cell without threading it through again.

import { Paths } from "./Paths.js";
import { GenerateError } from "./GenerateError.js";
import { Emitter } from "./Emitter.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";
import type { TableShape } from "./TableShape.js";

export class ApiEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly shapes: TableShape[],
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    const active = this.shapes.filter((shape) => shape.supportsQuery);
    this.assertUniqueGetters(active);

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

    const content = `${this.banner("The generated table facade. Extend it in api.ts; never edit it.")}import type { Database } from "${this.config.backendImport}";
${imports.length > 0 ? `${imports}\n` : ""}
/**
 * One getter per table, each backed by its own RPC adapter.
 *
 * The private database is kept so a project subclass can pass it to a use case
 * or cell without threading it through again.
 */
export class GeneratedApi {
  readonly #db: Database;
${fields.length > 0 ? `${fields}\n` : ""}
  constructor(db: Database) {
    this.#db = db;
${init.length > 0 ? `${init}\n` : ""}  }

  /** The database, for a subclass that adds use-case or cell getters. */
  protected get db(): Database {
    return this.#db;
  }
${getters.length > 0 ? `\n${getters}\n` : ""}}
`;

    return [{ path: this.config.layout.apiFile, content }];
  }

  private assertUniqueGetters(shapes: TableShape[]): void {
    const seen = new Map<string, string>();
    for (const shape of shapes) {
      const existing = seen.get(shape.getter);
      if (existing !== undefined) {
        throw new GenerateError(
          "GETTER_COLLISION",
          `Tables ${existing} and ${shape.table.name} both produce the API getter "${shape.getter}".`,
        );
      }
      seen.set(shape.getter, shape.table.name);
    }
  }
}
