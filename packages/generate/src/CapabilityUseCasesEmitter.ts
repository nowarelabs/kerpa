// Generated use cases for project capabilities.
//
// A capability owns policy and orchestration that a single table cannot. The
// generator emits the use-case shell: it holds the database (and the project
// runtime when one is configured), settles every call through `UseCase.run`,
// and delegates to a domain operation. Validators, policies, builders and
// mappers stay in `domains/`, so regenerating never overwrites application
// logic.
//
// This file is transport-neutral. `CapabilityRpcEmitter` is the Cap'n Web
// adapter; a Cell or a test can call the use case directly.

import { Paths } from "./Paths.js";
import { Emitter } from "./Emitter.js";
import { capabilityEntries, type CapabilityEntry } from "./CapabilityEntries.js";
import type { CapabilityDescriptor, GeneratedFile, ResolvedConfig } from "./types.js";

export class CapabilityUseCasesEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly capabilities: readonly CapabilityDescriptor[] = config.capabilities,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    if (this.capabilities.length === 0) return [];

    const file = Paths.join(this.config.layout.useCasesDir, "capabilities.generated.ts");
    const entries = capabilityEntries(this.capabilities);
    const runtime = this.config.capabilityRuntime;
    const imports = entries.map((entry) => this.imports(file, entry)).join("\n");
    const classes = entries.map((entry) => this.useCase(file, entry)).join("\n");

    const runtimeImport =
      runtime === undefined
        ? ""
        : `import type { ${runtime.name} } from "${Paths.relativeSpecifier(file, runtime.module)}";\n`;

    const content = `${this.banner(
      "Generated use cases for the project's capabilities.",
    )}import { UseCase, type Database, type Result } from "${this.config.backendImport}";
${runtimeImport}${imports}

${classes}
`;

    return [{ path: file, content }];
  }

  private imports(file: string, entry: CapabilityEntry): string {
    const operations = entry.methods.map((method) => method.descriptor.operation);
    const types = [
      ...new Set(entry.methods.map((method) => method.descriptor.resultType.name)),
    ].sort();
    const module = Paths.relativeSpecifier(file, entry.descriptor.module);
    const lines = [`import { ${operations.join(", ")} } from "${module}";`];
    if (types.length > 0) lines.push(`import type { ${types.join(", ")} } from "${module}";`);
    return lines.join("\n");
  }

  private useCase(file: string, entry: CapabilityEntry): string {
    const runtime = this.config.capabilityRuntime;
    const runtimeType = runtime?.name ?? "unknown";
    const constructor =
      runtime === undefined
        ? `  constructor(db: Database) {
    super(db);
  }`
        : `  readonly #runtime: ${runtimeType};

  constructor(db: Database, runtime: ${runtimeType}) {
    super(db);
    this.#runtime = runtime;
  }`;

    const methods = entry.methods
      .map((method) => {
        const parameters = method.args.map((arg) => `${arg}: unknown`).join(", ");
        const call = [
          "this.db",
          ...method.args,
          ...(runtime === undefined ? [] : ["this.#runtime"]),
        ].join(", ");
        const result = method.descriptor.resultType.name;
        return `  ${method.descriptor.method}(${parameters}): Promise<Result<${result}>> {
    return this.run(() => ${method.descriptor.operation}(${call}));
  }`;
      })
      .join("\n\n");

    return `/**
 * ${entry.descriptor.name}: generated use-case shell.
 *
 * Policy, validation and SQL live in \`${entry.descriptor.module}\`; this class
 * only supplies the database and the never-reject boundary.
 */
export class ${entry.useCaseClass} extends UseCase {
${constructor}

${methods}
}`;
  }
}
