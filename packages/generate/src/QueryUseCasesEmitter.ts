// Auto-generated use cases for typed `.sql` queries.
//
// A query file already declares its parameters, row shape and cardinality. When
// a capability is just "validate this input, map it onto the statement, run the
// statement", a hand-written use case adds no behaviour; this emitter wraps
// every discovered query in one class so application code can call it without
// another file.
//
// The input contract, validation and parameter mapping live in a created-once
// policy file (`QueryPolicyEmitter`). That keeps the use case generated while
// leaving the domain-specific parts editable.
//
// The generated class stays transport-neutral. It holds the same `Database` the
// table verticals use and returns a `Result`, so an API facade can expose it
// directly or a project can compose it from its own use case. The transport
// adapter lives in `QueryRpcEmitter`; this file never imports Cap'n Web.

import { Paths } from "./Paths.js";
import { Emitter } from "./Emitter.js";
import { queryEntries, queryResultType, type QueryEntry } from "./QueryEntries.js";
import type { GeneratedFile, QueryDescriptor, ResolvedConfig } from "./types.js";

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
    const entries = queryEntries(this.queries);
    const backend = this.config.backendImport;
    const hasExec = entries.some((entry) => entry.descriptor.cardinality === "exec");

    const imports = entries
      .map(
        (entry) =>
          `import ${entry.variable}, { type ${entry.rowType} } from "${Paths.relativeSpecifier(file, entry.descriptor.file)}";`,
      )
      .join("\n");

    const policyImports = entries
      .map(
        (entry) =>
          `import { ${entry.validatorClass}, ${entry.mapperClass}, type ${entry.inputType} } from "${Paths.relativeSpecifier(file, this.policyFile(entry))}";`,
      )
      .join("\n");

    const methods = entries.map((entry) => this.method(entry)).join("\n\n");

    const content = `${this.banner(
      "Generated use cases for the project's typed SQL queries.",
    )}import { UseCase, type Result${hasExec ? ", type RunResult" : ""} } from "${backend}";
${imports}
${policyImports}

/**
 * One method per typed query.
 *
 * Each method validates through its generated policy, maps the input onto the
 * statement's parameters and returns the query's cardinality directly: \`many\`
 * is an array, \`maybeOne\` is \`Row | null\`, \`one\` is \`Row\`, and \`exec\` is the
 * run result. The class is a use case, so unexpected throws still become
 * problem results.
 */
export class GeneratedQueries extends UseCase {
${methods}
}
`;

    return [{ path: file, content }];
  }

  private method(entry: QueryEntry): string {
    const { descriptor, variable, method, rowType, inputType, validatorClass, mapperClass } = entry;
    const result = queryResultType(descriptor.cardinality, rowType);
    const optional = descriptor.params.length === 0 ? " = {}" : "";

    return `  ${method}(input: ${inputType}${optional}): Promise<Result<${result}>> {
    return this.run(async () => {
      const checked = new ${validatorClass}().validate(input);
      if (!checked.ok) return checked;

      return this.db.query(${variable}, new ${mapperClass}().toParams(checked.value));
    });
  }`;
  }

  private policyFile(entry: QueryEntry): string {
    return Paths.join(this.config.layout.queryPolicyDir, `${entry.policyStem}.ts`);
  }
}
