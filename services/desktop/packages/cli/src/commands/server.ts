import { consola } from "consola";

import { BaseCommand } from "../base.js";
import type { ProjectContext } from "../context.js";
import { bundle } from "../vite.js";

export class ServerCommand extends BaseCommand {
  readonly description = "Bundle the workerd worker into build/server.js.";

  async run(context: ProjectContext) {
    consola.start("Building the server");
    await bundle(context, "vite.server.config.ts");
  }
}
