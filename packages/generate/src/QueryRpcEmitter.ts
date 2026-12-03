// The transport adapter for generated query use cases.
//
// `GeneratedQueries` deliberately extends `UseCase`, not `RpcTarget`, so a
// Durable Object or a test can call it without importing Cap'n Web. Exposing it
// directly would copy an object with methods across the wire; instead this
// emitter produces the one `RpcTarget` the API facade needs, with the same
// method names and input contracts as the use case.
//
// The input type comes from the created-once query policy, so changing a
// validator's caller-facing shape updates the wire contract in one place.

import { Paths } from "./Paths.js";
import { Emitter } from "./Emitter.js";
import { queryEntries, queryResultType, type QueryEntry } from "./QueryEntries.js";
import type { GeneratedFile, QueryDescriptor, ResolvedConfig } from "./types.js";

export class QueryRpcEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly queries: readonly QueryDescriptor[] = config.queries,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    if (this.queries.length === 0) return [];

    const file = Paths.join(this.config.layout.rpcDir, "queries.generated.ts");
    const useCasesFile = Paths.join(this.config.layout.useCasesDir, "queries.generated.ts");
    const entries = queryEntries(this.queries);
    const backend = this.config.backendImport;
    const hasExec = entries.some((entry) => entry.descriptor.cardinality === "exec");

    const rowImports = entries
      .map(
        (entry) =>
          `import type { ${entry.rowType} } from "${Paths.relativeSpecifier(file, entry.descriptor.file)}";`,
      )
      .join("\n");

    const inputImports = entries
      .map(
        (entry) =>
          `import type { ${entry.inputType} } from "${Paths.relativeSpecifier(file, this.policyFile(entry))}";`,
      )
      .join("\n");

    const methods = entries.map((entry) => this.method(entry)).join("\n\n");

    const content = `${this.banner(
      "RPC adapter for the project's typed SQL query use cases.",
    )}import { RpcTarget } from "capnweb";
import type { Database, Result${hasExec ? ", RunResult" : ""} } from "${backend}";
${rowImports}
${inputImports}
import { GeneratedQueries } from "${Paths.relativeSpecifier(file, useCasesFile)}";

/**
 * The query capability.
 *
 * One method per typed query, delegating to the generated use case. Extends
 * \`RpcTarget\` so the API facade can expose it directly over Cap'n Web.
 */
export class QueriesRpc extends RpcTarget {
  readonly #queries: GeneratedQueries;

  constructor(db: Database) {
    super();
    this.#queries = new GeneratedQueries(db);
  }

${methods}
}
`;

    return [{ path: file, content }];
  }

  private method(entry: QueryEntry): string {
    const { descriptor, method, inputType, rowType } = entry;
    const result = queryResultType(descriptor.cardinality, rowType);
    const optional = descriptor.params.length === 0 ? " = {}" : "";

    return `  ${method}(input: ${inputType}${optional}): Promise<Result<${result}>> {
    return this.#queries.${method}(input);
  }`;
  }

  private policyFile(entry: QueryEntry): string {
    return Paths.join(this.config.layout.queryPolicyDir, `${entry.policyStem}.ts`);
  }
}
