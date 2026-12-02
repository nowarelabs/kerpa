// The scaffold for a use case and its transport-neutral adapter.
//
// Both files are create-once: the point is to give the application a correct
// starting point, not to rewrite the capability once it has real logic.

import { Naming } from "./Naming.js";
import { Paths } from "./Paths.js";
import { GenerateError } from "./GenerateError.js";
import { Emitter } from "./Emitter.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";

export class UseCaseEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly name: string,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    const stem = Naming.snake(this.name);
    if (stem === "") {
      throw new GenerateError(
        "INVALID_NAME",
        `"${this.name}" does not produce a usable file name.`,
      );
    }

    const prefix = Naming.pascal(stem);
    const useCaseFile = Paths.join(this.config.layout.useCasesDir, `${stem}.ts`);
    const rpc = Paths.join(this.config.layout.rpcDir, `${stem}.ts`);

    const useCase = `import { Results, UseCase, type Result } from "${this.config.backendImport}";

/**
 * ${prefix} capability.
 *
 * A use case owns work one table vertical does not: a join, a typed statement,
 * or a sequence of writes. It imports no transport module.
 */
export class ${prefix}UseCase extends UseCase {
  execute(input: unknown): Promise<Result<unknown>> {
    return this.run(async () => {
      // TODO: replace with a typed statement using this.db.
      return Results.ok(input);
    });
  }
}
`;

    const adapter = `import { RpcTarget } from "capnweb";

import type { Database, Result } from "${this.config.backendImport}";
import { ${prefix}UseCase } from "${Paths.relativeSpecifier(rpc, useCaseFile)}";

/** RPC adapter for ${prefix}UseCase. Extends \`RpcTarget\` so it can be exposed directly. */
export class ${prefix}Rpc extends RpcTarget {
  readonly #useCase: ${prefix}UseCase;

  constructor(db: Database) {
    super();
    this.#useCase = new ${prefix}UseCase(db);
  }

  execute(input: unknown): Promise<Result<unknown>> {
    return this.#useCase.execute(input);
  }
}
`;

    return [
      { path: useCaseFile, content: useCase, mode: "create" },
      { path: rpc, content: adapter, mode: "create" },
    ];
  }
}
