// The generated service registry.
//
// It is a plain object of classes, not a dynamic dispatcher: a consumer can
// import the exact service it wants, and `ServiceTable` / `ServiceOperation`
// still give autocomplete for code that dispatches by name.

import { Naming } from "./Naming.js";
import { TableOperations } from "./TableOperations.js";
import { Emitter } from "./Emitter.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";
import type { TableShape } from "./TableShape.js";

export class RegistryEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly shapes: TableShape[],
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    const active = this.shapes.filter((shape) => shape.supportsQuery);
    const imports: string[] = [];
    const entries: string[] = [];

    for (const shape of active) {
      const operations = TableOperations.supported(shape)
        .map(({ operation, file }) => {
          const className = `${shape.prefix}${Naming.pascal(operation)}Service`;
          imports.push(`import { ${className} } from "./${shape.table.name}/${file}";`);
          return `    ${Naming.quoteKey(operation)}: ${className},`;
        })
        .join("\n");
      entries.push(`  ${Naming.quoteKey(shape.table.name)}: {\n${operations}\n  },`);
    }

    const content = `${this.banner("The generated service registry. Import `registry` to dispatch by table.")}${
      imports.length > 0 ? `${imports.join("\n")}\n\n` : ""
    }export const registry = {
${entries.join("\n")}
} as const;

export const serviceRegistry = registry;
export type ServiceTable = keyof typeof registry;
${
  active.length === 0
    ? "export type ServiceOperation = never;"
    : "export type ServiceOperation = keyof (typeof registry)[ServiceTable];"
}
`;

    return [{ path: this.config.layout.registryFile, content }];
  }
}
