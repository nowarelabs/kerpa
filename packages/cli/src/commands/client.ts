import { consola } from "consola";

import { BaseCommand } from "../base.js";
import type { ProjectContext } from "../context.js";
import { bundle } from "../vite.js";

export class ClientCommand extends BaseCommand {
  readonly description = "Bundle the browser entry into build/.";

  async run(context: ProjectContext) {
    consola.start("Building the client");
    await bundle(context, "vite.config.ts");
  }
}
