import { BaseCommand, type CommandArgs } from "../base.js";
import type { ProjectContext } from "../context.js";
import { BuildCommand } from "./build.js";
import { portArg, StartCommand } from "./start.js";

export class DevCommand extends BaseCommand {
  readonly description = "Build and serve the service.";

  readonly args = {
    port: portArg,
    build: {
      type: "boolean" as const,
      description: "Build before serving.",
      default: true,
    },
  };

  async run(context: ProjectContext, args: CommandArgs) {
    if (args.build !== false) await new BuildCommand().run(context);
    await new StartCommand().run(context, args);
  }
}
