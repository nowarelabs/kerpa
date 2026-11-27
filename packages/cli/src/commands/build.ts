// Build only the pieces the project actually configures or provides.

import { consola } from "consola";

import { BaseCommand } from "../base.js";
import type { ProjectContext } from "../context.js";
import { loadKerpaConfig } from "../project-config.js";
import { resolveProjectParts } from "../shell/resolve.js";
import { ClientCommand } from "./client.js";
import { CssCommand } from "./css.js";
import { DocsCommand } from "./docs.js";
import { ServerCommand } from "./server.js";
import { ShellCommand } from "./shell.js";

export class BuildCommand extends BaseCommand {
  readonly description = "Build the client, the API pages, the server and the stylesheet.";

  async run(context: ProjectContext) {
    const config = await loadKerpaConfig(context);
    const parts = resolveProjectParts(context, config);

    if (config.shell) await new ShellCommand().run(context, { _: [] });
    if (parts.hasClient || parts.hasHtml) await new ClientCommand().run(context);
    if (parts.hasDocs) await new DocsCommand().run(context);
    if (parts.hasServer) await new ServerCommand().run(context);
    if (parts.hasCss) await new CssCommand().run(context);

    consola.success(`${context.name} built into build/`);
  }
}
