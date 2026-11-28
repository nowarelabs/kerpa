import { BaseCommand, type CommandArgs } from "../base.js";
import type { ProjectContext } from "../context.js";
import { DevOrchestrator } from "../dev/orchestrator.js";
import { loadKerpaConfig } from "../project-config.js";
import { portArg } from "./start.js";

export class DevCommand extends BaseCommand {
  readonly description = "Build, supervise companion services, watch templates/CSS, and serve.";

  readonly args = {
    port: portArg,
    build: {
      type: "boolean" as const,
      description: "Build before serving.",
      default: true,
    },
    watch: {
      type: "boolean" as const,
      description: "Watch templates and CSS for changes.",
      default: true,
    },
  };

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await loadKerpaConfig(context, "development");
    const orchestrator = new DevOrchestrator(context, config);
    await orchestrator.run({
      port: typeof args.port === "string" ? args.port : undefined,
      build: args.build !== false,
      watch: args.watch !== false,
    });
  }
}
