import { consola } from "consola";

import { BaseCommand, type CommandArgs } from "../base.js";
import type { ProjectContext } from "../context.js";
import { Runner } from "../runner.js";
import { TypesCommand } from "./types.js";

/**
 * The template declarations come first because they are input to the check:
 * `tsc` has to see the generated `*Data` and `*Refs` before it can check the
 * code that uses them.
 */
export class TypecheckCommand extends BaseCommand {
  readonly description = "Type-check the project, sources and templates together.";

  async run(context: ProjectContext, args: CommandArgs) {
    await new TypesCommand().run(context, args);

    consola.start("Type-checking");
    await new Runner(context).exec("tsc", [
      "--noEmit",
      "--runExternalCode",
      "-p",
      "tsconfig.json",
    ]);
  }
}
