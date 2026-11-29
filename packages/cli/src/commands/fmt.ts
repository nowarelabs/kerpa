import { consola } from "consola";

import { BaseCommand, type CommandArgs } from "../base.js";
import type { ProjectContext } from "../context.js";
import { loadKerpaConfig } from "../project-config.js";
import { IgnoreFile } from "../quality/ignore-file.js";
import { Runner, vitePlusEnv } from "../runner.js";

export class FmtCommand extends BaseCommand {
  readonly description = "Format the project with oxfmt.";

  readonly args = {
    check: {
      type: "boolean" as const,
      description: "Report what would change instead of writing it.",
      default: false,
    },
  };

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await loadKerpaConfig(context);

    consola.start(args.check ? "Checking formatting" : "Formatting");
    await IgnoreFile.run(context, config, (ignore) =>
      new Runner(context).exec(
        "oxfmt",
        ["--ignore-path", ignore, ...(args.check ? ["--check"] : []), ...args._],
        // oxfmt takes its settings from the `fmt` block of `vite.config.ts`,
        // which it only reads when Vite+ appears to have started it.
        vitePlusEnv(),
      ),
    );
  }
}
