import { consola } from "consola";

import { BaseCommand, type CommandArgs } from "../base.js";
import type { ProjectContext } from "../context.js";
import { FmtCommand } from "./fmt.js";
import { LintCommand } from "./lint.js";
import { VerifyCommand } from "./verify.js";

/** Formatting, linting, and project invariants together. */
export class CheckCommand extends BaseCommand {
  readonly description = "Check formatting, linting, and project invariants.";

  readonly args = {
    verify: {
      type: "boolean" as const,
      description: "Run structural and project-declared invariants.",
      default: true,
    },
  };

  async run(context: ProjectContext, args: CommandArgs) {
    await new FmtCommand().run(context, { ...args, check: true });
    await new LintCommand().run(context, args);
    if (args.verify !== false) {
      await new VerifyCommand().run(context);
    }

    consola.success("Formatting, linting, and invariants agree.");
  }
}
