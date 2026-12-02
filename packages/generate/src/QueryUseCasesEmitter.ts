// Auto-generated use cases for typed `.sql` queries.
//
// A query file already declares its parameters, row shape and cardinality. When
// a capability is just "run this statement and return the result", a hand
// written use case adds no behaviour; this emitter wraps every discovered query
// in one class so application code can call it without another file.
//
// The generated class stays transport-neutral. It holds the same `Database` the
// table verticals use and returns a `Result`, so an API facade can expose it
// directly or a project can compose it from its own use case.

import { Naming } from "./Naming.js";
import { Paths } from "./Paths.js";
import { GenerateError } from "./GenerateError.js";
import { Emitter } from "./Emitter.js";
import type { GeneratedFile, QueryDescriptor, ResolvedConfig } from "./types.js";

interface QueryEntry {
  descriptor: QueryDescriptor;
  variable: string;
  method: string;
  paramsType: string;
  rowType: string;
}

export class QueryUseCasesEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly queries: readonly QueryDescriptor[] = config.queries,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    if (this.queries.length === 0) return [];

    const file = Paths.join(this.config.layout.useCasesDir, "queries.generated.ts");
    const entries = this.entries();
    const backend = this.config.backendImport;
    const hasExec = entries.some((entry) => entry.descriptor.cardinality === "exec");

    const imports = entries
      .map(
        (entry) =>
          `import ${entry.variable}, { type ${entry.paramsType}, type ${entry.rowType} } from "${Paths.relativeSpecifier(file, entry.descriptor.file)}";`,
      )
      .join("\n");

    const methods = entries.map((entry) => this.method(entry)).join("\n\n");

    const content = `${this.banner(
      "Generated use cases for the project's typed SQL queries.",
    )}import { UseCase, type Result${hasExec ? ", type RunResult" : ""} } from "${backend}";
${imports}

/**
 * One method per typed query.
 *
 * Methods return the query's cardinality directly: \`many\` is an array,
 * \`maybeOne\` is \`Row | null\`, \`one\` is \`Row\`, and \`exec\` is the run result.
 * The class is a use case, so unexpected throws still become problem results.
 */
export class GeneratedQueries extends UseCase {
${methods}
}
`;

    return [{ path: file, content }];
  }

  private entries(): QueryEntry[] {
    const byMethod = new Map<string, string>();
    return [...this.queries]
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

        return {
          descriptor,
          variable: `q${Naming.pascal(descriptor.typeName)}`,
          method,
          paramsType: `${descriptor.typeName}Params`,
          rowType: `${descriptor.typeName}Row`,
        };
      });
  }

  private method(entry: QueryEntry): string {
    const { descriptor, variable, method, paramsType, rowType } = entry;
    const result = this.resultType(descriptor.cardinality, rowType);
    const optional = descriptor.params.length === 0 ? " = {}" : "";

    return `  ${method}(params: ${paramsType}${optional}): Promise<Result<${result}>> {
    return this.run(() => this.db.query(${variable}, params));
  }`;
  }

  private resultType(cardinality: QueryDescriptor["cardinality"], rowType: string): string {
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
}
