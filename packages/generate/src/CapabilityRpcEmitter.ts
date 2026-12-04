// The transport adapter for generated capability use cases.
//
// One `RpcTarget` per capability. Each method forwards to the generated use
// case, which owns the never-reject boundary. The input is deliberately
// `unknown`: the domain validator is the only place that decides a shape is
// acceptable.

import { Paths } from "./Paths.js";
import { Emitter } from "./Emitter.js";
import { capabilityEntries, type CapabilityEntry } from "./CapabilityEntries.js";
import type { CapabilityDescriptor, GeneratedFile, ResolvedConfig } from "./types.js";

export class CapabilityRpcEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly capabilities: readonly CapabilityDescriptor[] = config.capabilities,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    if (this.capabilities.length === 0) return [];

    const file = Paths.join(this.config.layout.rpcDir, "capabilities.generated.ts");
    const useCasesFile = Paths.join(this.config.layout.useCasesDir, "capabilities.generated.ts");
    const entries = capabilityEntries(this.capabilities);
    const runtime = this.config.capabilityRuntime;

    const typeImports = entries.map((entry) => this.typeImports(file, entry)).join("\n");
    const imports = entries
      .map(
        (entry) =>
          `import { ${entry.useCaseClass} } from "${Paths.relativeSpecifier(
            file,
            useCasesFile,
          )}";`,
      )
      .join("\n");

    const runtimeImport =
      runtime === undefined
        ? ""
        : `import type { ${runtime.name} } from "${Paths.relativeSpecifier(file, runtime.module)}";\n`;

    const classes = entries.map((entry) => this.rpc(file, entry)).join("\n");

    const content = `${this.banner(
      "RPC adapters for the project's capabilities.",
    )}import { RpcTarget } from "capnweb";
import type { Database, Result } from "${this.config.backendImport}";
${runtimeImport}${typeImports}
${imports}

${classes}
`;

    return [{ path: file, content }];
  }

  private typeImports(file: string, entry: CapabilityEntry): string {
    const module = Paths.relativeSpecifier(file, entry.descriptor.module);
    const types = [...new Set(entry.methods.map((method) => method.descriptor.resultType.name))].sort();
    if (types.length === 0) return "";
    return `import type { ${types.join(", ")} } from "${module}";`;
  }

  private rpc(file: string, entry: CapabilityEntry): string {
    const runtime = this.config.capabilityRuntime;
    const runtimeType = runtime?.name ?? "unknown";
    const constructorArgs = runtime === undefined ? "db: Database" : `db: Database, runtime: ${runtimeType}`;
    const useCaseArgs = runtime === undefined ? "db" : "db, runtime";

    const methods = entry.methods
      .map((method) => {
        const args = method.args.map((arg) => `${arg}: unknown`).join(", ");
        const callArgs = method.args.join(", ");
        return `  ${method.descriptor.method}(${args}): Promise<Result<${method.descriptor.resultType.name}>> {
    return this.#useCase.${method.descriptor.method}(${callArgs});
  }`;
      })
      .join("\n\n");

    return `/**
 * ${entry.descriptor.name} over Cap'n Web.
 */
export class ${entry.rpcClass} extends RpcTarget {
  readonly #useCase: ${entry.useCaseClass};

  constructor(${constructorArgs}) {
    super();
    this.#useCase = new ${entry.useCaseClass}(${useCaseArgs});
  }

${methods}
}`;
  }
}
