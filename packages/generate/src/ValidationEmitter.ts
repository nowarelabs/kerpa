// Schema-derived field rules and one validator per table.
//
// The rules are data so a project can inspect them, override them, or reuse
// them in a form. The validator is a thin call into `@kerpa/backend`'s
// `Validation`, which keeps the problem shape consistent with the planner.

import { Emitter } from "./Emitter.js";
import { Naming } from "./Naming.js";
import type { GeneratedFile, ResolvedConfig, ValidationRule } from "./types.js";
import type { TableShape } from "./TableShape.js";

export class ValidationEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly shapes: readonly TableShape[],
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    const tables = this.shapes.map((shape) => ({
      shape,
      name: `${Naming.apiGetter(shape.table.name)}Fields`,
      fn: `validate${shape.prefix}`,
    }));

    const rules = tables
      .map(
        ({ shape, name }) => `export const ${name}: FieldRules = ${this.rules(shape.rules)};`,
      )
      .join("\n\n");

    const functions = tables
      .map(
        ({ shape, name, fn }) => `/** Validate ${shape.table.name} input before it reaches the planner. */
export function ${fn}(
  input: unknown,
  options: { partial?: boolean; strict?: boolean } = {},
): Result<Record<string, unknown>> {
  return Validation.record(input, ${name}, options);
}`,
      )
      .join("\n\n");

    const registry = tables
      .map(({ shape, fn }) => `  ${Naming.quoteKey(shape.table.name)}: ${fn},`)
      .join("\n");

    const content = `${this.banner("Schema-derived validators. Regenerate when the schema or validators change.")}import { Validation, type FieldRules, type Result } from "${this.config.backendImport}";

${rules}

${functions}

/** Validators by table name, for an admin or form layer. */
export const validators = {
${registry}
} as const;
`;

    return [{ path: this.config.layout.validationFile, content }];
  }

  private rules(rules: Record<string, ValidationRule>): string {
    const entries = Object.entries(rules).map(([column, rule]) => {
      const fields = Object.entries(rule)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => `${key}: ${literal(value)}`);
      return `  ${Naming.quoteKey(column)}: { ${fields.join(", ")} },`;
    });
    return entries.length === 0 ? "{}" : `{\n${entries.join("\n")}\n}`;
  }
}

function literal(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(literal).join(", ")}]`;
  return JSON.stringify(value);
}
