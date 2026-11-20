import { consola } from "consola";

import { BaseCommand, type CommandArgs } from "../base.js";
import type { ProjectContext } from "../context.js";
import { FmtCommand } from "./fmt.js";
import { LintCommand } from "./lint.js";

/** Formatting and linting together, which is what a check has to pass. */
export class CheckCommand extends BaseCommand {
  readonly description = "Check formatting and linting.";

  async run(context: ProjectContext, args: CommandArgs) {
    await new FmtCommand().run(context, { ...args, check: true });
    await new LintCommand().run(context, args);

    consola.success("Formatting and linting agree.");
  }
}
