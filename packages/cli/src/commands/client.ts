import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

import { consola } from "consola";

import { BaseCommand } from "../base.js";
import type { ProjectContext } from "../context.js";
import { loadKerpaConfig } from "../project-config.js";
import { resolveProjectParts } from "../shell/resolve.js";
import { sqlOptions } from "../sql.js";
import { bundle } from "../vite.js";

export class ClientCommand extends BaseCommand {
  readonly description = "Bundle the browser entry into build/.";

  async run(context: ProjectContext) {
    const config = await loadKerpaConfig(context);
    const parts = resolveProjectParts(context, config);

    if (!parts.hasClient) {
      if (parts.hasHtml) {
        await writeHtmlPages(context, parts, config.client?.outDir ?? "build");
      } else {
        consola.info("Skipping client build (no vite.config.ts or client.entry).");
      }
      return;
    }

    consola.start("Building the client");
    if (context.has("vite.config.ts")) {
      await bundle(context, "vite.config.ts", sqlOptions(config));
      return;
    }

    const { build } = await import("vite-plus");
    const [{ htmlTemplates }, { sqlQueries }] = await Promise.all([
      import("@kerpa/content-mapper/vite"),
      import("@kerpa/sql-mapper/vite"),
    ]);
    const plugins = [
      sqlQueries({ ...sqlOptions(config), root: context.root }),
      ...(parts.templatesDir && parts.hasHtml
        ? [
            htmlTemplates({
              templatesDir: parts.templatesDir,
              page: parts.htmlFile,
            }),
          ]
        : []),
    ];

    await build({
      root: context.root,
      configFile: false,
      plugins,
      build: {
        outDir: config.client?.outDir ?? "build",
        emptyOutDir: false,
        target: "es2022",
        lib: {
          entry: parts.clientEntry!,
          formats: ["es"],
          fileName: () => config.client?.fileName ?? "client.js",
        },
      },
    });

    if (parts.hasHtml) await writeHtmlPages(context, parts, config.client?.outDir ?? "build");
  }
}

async function writeHtmlPages(
  context: ProjectContext,
  parts: ReturnType<typeof resolveProjectParts>,
  outDir: string,
): Promise<void> {
  const [{ Pages }, { formatDiagnostics, inject }] = await Promise.all([
    import("@kerpa/content-mapper"),
    import("@kerpa/content-mapper/vite"),
  ]);
  const pages = Pages.discover({
    root: context.root,
    templatesDir: parts.templatesDir,
    page: parts.htmlFile,
  });
  const diagnostics = pages.check();
  if (diagnostics.length > 0) {
    throw new Error(formatDiagnostics(diagnostics, context.root));
  }

  const outputDir = context.path(outDir);
  const pagePaths = new Set(pages.pagePaths());
  pagePaths.add(context.path(parts.htmlFile));

  for (const page of pagePaths) {
    const source = readFileSync(page, "utf8");
    const output = pages.templatesFor(page)
      ? inject(source, (indent) => pages.markupFor(page, indent))
      : source;
    const target = join(outputDir, basename(page));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, output);
  }
}
