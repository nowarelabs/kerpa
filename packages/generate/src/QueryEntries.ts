// Shared shape for the two generated views of a typed query.
//
// `QueryUseCasesEmitter` turns each discovered `.sql` file into a method on a
// transport-neutral use case, and `QueryRpcEmitter` exposes the same methods as
// an `RpcTarget`. Both must agree on the variable, method and type names, so
// the derivation lives here once.

import { Naming } from "./Naming.js";
import { GenerateError } from "./GenerateError.js";
import type { QueryDescriptor } from "./types.js";

export interface QueryEntry {
  descriptor: QueryDescriptor;
  /** Import binding for the query module itself. */
  variable: string;
  /** Method name on `GeneratedQueries` and `QueriesRpc`. */
  method: string;
  /** File stem for the created-once validator and mapper. */
  policyStem: string;
  paramsType: string;
  rowType: string;
  /** Caller-facing input type, owned by the policy file. */
  inputType: string;
  validatorClass: string;
  mapperClass: string;
}

export function queryEntries(queries: readonly QueryDescriptor[]): QueryEntry[] {
  const byMethod = new Map<string, string>();

  return [...queries]
    .sort((left, right) => left.file.localeCompare(right.file))
    .map((descriptor) => {
      const method = Naming.camel(descriptor.typeName);
      const previous = byMethod.get(method);
      if (previous !== undefined) {
        throw new GenerateError(
          "QUERY_NAME_COLLISION",
          `Queries ${previous} and ${descriptor.file} both produce the use-case method "${method}". Rename one file or its directory.`,
        );
      }
      byMethod.set(method, descriptor.file);

      const prefix = Naming.pascal(descriptor.typeName);

      return {
        descriptor,
        variable: `q${prefix}`,
        method,
        policyStem: Naming.snake(descriptor.typeName),
        paramsType: `${prefix}Params`,
        rowType: `${prefix}Row`,
        inputType: `${prefix}Input`,
        validatorClass: `${prefix}Validator`,
        mapperClass: `${prefix}Mapper`,
      };
    });
}

/**
 * The entries a transport may expose.
 *
 * `GeneratedQueries` is the full, transport-neutral set: an application use
 * case can call a mutation through it exactly as it would call `db.query`.
 * `QueriesRpc` is different — it is reachable by any client — so mutations and
 * `exec` statements stay off it. They run through a use case that applies its
 * policy first, never through a generated pass-through method.
 */
export function exposedQueryEntries(queries: readonly QueryDescriptor[]): QueryEntry[] {
  return queryEntries(queries).filter(
    (entry) =>
      entry.descriptor.cardinality !== "exec" &&
      !entry.descriptor.file.split("/").includes("mutations"),
  );
}

/** The TypeScript value a query's cardinality maps to inside `Result<T>`. */
export function queryResultType(
  cardinality: QueryDescriptor["cardinality"],
  rowType: string,
): string {
  switch (cardinality) {
    case "many":
      return `${rowType}[]`;
    case "one":
      return rowType;
    case "maybeOne":
      return `${rowType} | null`;
    case "exec":
      return "RunResult";
  }
}
