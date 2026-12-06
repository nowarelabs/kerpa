// A mutation use case with an explicit authorization step.
//
// Query and capability use cases are generated from what the application
// declares. A mutation is a write path whose policy is not derivable, so this
// scaffold gives it the shape and leaves `authorize` and `execute` to the
// project.

import { Naming } from "./Naming.js";
import { Paths } from "./Paths.js";
import { GenerateError } from "./GenerateError.js";
import { Emitter } from "./Emitter.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";

export class MutationEmitter extends Emitter {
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
        `"${this.name}" does not produce a usable mutation name.`,
      );
    }

    const prefix = Naming.pascal(stem);
    const file = Paths.join(this.config.layout.mutationDir, `${stem}.ts`);

    const content = `// Created once by @kerpa/generate. Change the input, authorization and write
// to match the application; rerunning \`kerpa generate\` will not overwrite it.
import {
  MutationUseCase,
  Results,
  type MutationContext,
  type Result,
} from "${this.config.backendImport}";

export interface ${prefix}Input {
  [key: string]: unknown;
}

export interface ${prefix}Output {
  [key: string]: unknown;
}

/**
 * ${prefix}.
 *
 * \`mutate()\` calls \`authorize()\` first and never reaches \`execute()\` when the
 * actor is refused. Add the write through \`this.db\` in \`execute\`.
 */
export class ${prefix}Mutation extends MutationUseCase<${prefix}Input, ${prefix}Output> {
  protected authorize(
    _input: ${prefix}Input,
    context: MutationContext,
  ): Promise<Result<true>> {
    if (context.actor === null) {
      return Promise.resolve(
        Results.fail({
          type: "https://kerpa.dev/problems/unauthorized",
          title: "Unauthorized",
          status: 401,
          detail: "A signed-in actor is required.",
          code: "UNAUTHORIZED_ERROR",
        }),
      );
    }
    return Promise.resolve(Results.ok(true));
  }

  protected execute(
    input: ${prefix}Input,
    _context: MutationContext,
  ): Promise<Result<${prefix}Output>> {
    // TODO: run the statement and return the written row.
    return Promise.resolve(Results.ok(input as ${prefix}Output));
  }
}
`;

    return [{ path: file, content, mode: "create" }];
  }
}
