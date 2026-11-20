// Everything, in the order the pieces depend on each other: the client bundle
// owns `build/` and empties it, the docs and the server add to it, and the
// stylesheet is compiled from source each time.

import { consola } from "consola";

import { BaseCommand } from "../base.js";
import type { ProjectContext } from "../context.js";
import { ClientCommand } from "./client.js";
import { CssCommand } from "./css.js";
import { DocsCommand } from "./docs.js";
import { ServerCommand } from "./server.js";

export class BuildCommand extends BaseCommand {
  readonly description = "Build the client, the API pages, the server and the stylesheet.";

  async run(context: ProjectContext) {
    await new ClientCommand().run(context);
    await new DocsCommand().run(context);
    await new ServerCommand().run(context);
    await new CssCommand().run(context);

    consola.success(`${context.name} built into build/`);
  }
}
