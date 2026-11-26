// The scaffold for a scheduling or transport cell.
//
// A cell schedules or transports a use case and contains no SQL. A Durable
// Object composes this class (or copies `ping`) and supplies its own
// constructor; this file imports no platform module.

import { Naming } from "./Naming.js";
import { Paths } from "./Paths.js";
import { GenerateError } from "./GenerateError.js";
import { Emitter } from "./Emitter.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";

export class CellEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly name: string,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    const className = this.name.endsWith("Cell") ? this.name : `${this.name}Cell`;
    const stem = Naming.snake(className.slice(0, -"Cell".length));
    if (stem === "" || className === "Cell") {
      throw new GenerateError(
        "INVALID_NAME",
        `"${this.name}" does not produce a usable cell name.`,
      );
    }

    const content = `import { CellBase, Results, type Result } from "${this.config.backendImport}";

export interface ${className}Ping {
  scope: string | null;
}

/**
 * ${className}.
 *
 * A cell schedules or transports a use case and contains no SQL. A Durable
 * Object composes this class (or copies \`ping\`) and supplies its own
 * constructor; this file imports no platform module.
 */
export class ${className} extends CellBase<unknown> {
  ping(): Promise<Result<${className}Ping>> {
    return this.run(async () => Results.ok({ scope: this.scope }));
  }
}
`;

    return [
      {
        path: Paths.join(this.config.layout.cellsDir, `${stem}.cell.ts`),
        content,
        mode: "create",
      },
    ];
  }
}
