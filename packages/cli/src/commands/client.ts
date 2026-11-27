import { consola } from "consola";

import { BaseCommand } from "../base.js";
import type { ProjectContext } from "../context.js";
import { loadKerpaConfig } from "../project-config.js";
import { resolveProjectParts } from "../shell/resolve.js";
import { bundle } from "../vite.js";

export class ClientCommand extends BaseCommand {
  readonly description = "Bundle the browser entry into build/.";

  async run(context: ProjectContext) {
    const config = await loadKerpaConfig(context);
    const parts = resolveProjectParts(context, config);

    if (!parts.hasClient) {
      consola.info("Skipping client build (no vite.config.ts or client.entry).");
      return;
    }

    consola.start("Building the client");
    if (context.has("vite.config.ts")) {
      await bundle(context, "vite.config.ts");
      return;
    }

    const { build } = await import("vite-plus");
    const { htmlTemplates } = await import("@kerpa/content-mapper/vite");
    const plugins =
      parts.templatesDir && parts.hasHtml
        ? [
            htmlTemplates({
              templatesDir: parts.templatesDir,
              page: parts.htmlFile,
            }),
          ]
        : [];

    await build({
      root: context.root,
      configFile: false,
      plugins,
      build: {
        outDir: config.client?.outDir ?? "build",
        emptyOutDir: true,
        target: "es2022",
        lib: {
          entry: parts.clientEntry!,
          formats: ["es"],
          fileName: () => config.client?.fileName ?? "client.js",
        },
      },
    });
  }
}
