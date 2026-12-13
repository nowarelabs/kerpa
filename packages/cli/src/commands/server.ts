import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { consola } from "consola";

import { BaseCommand } from "../base.js";
import type { ProjectContext } from "../context.js";
import { loadKerpaConfig } from "../project-config.js";
import { Formatter } from "../quality/formatter.js";
import {
  resolveProjectParts,
  resolveShellServerImport,
  resolveShellWorkerPath,
} from "../shell/resolve.js";
import { ShellDeclarationsGenerator } from "../shell/declarations-generator.js";
import { ShellWorkerGenerator } from "../shell/worker-generator.js";
import { sqlOptions } from "../sql.js";
import { bundle } from "../vite.js";

export class ServerCommand extends BaseCommand {
  readonly description = "Bundle the workerd worker into build/server.js.";

  async run(context: ProjectContext) {
    const config = await loadKerpaConfig(context);
    const parts = resolveProjectParts(context, config);

    if (!parts.hasServer) {
      consola.info(
        "Skipping server build (no vite.server.config.ts, server.entry, or shell config).",
      );
      return;
    }

    consola.start("Building the server");
    if (context.has("vite.server.config.ts")) {
      await bundle(context, "vite.server.config.ts", sqlOptions(config));
      return;
    }

    let entry = parts.serverEntry;
    if (config.shell) {
      const workerOut = resolveShellWorkerPath(context, config, parts);
      const generatedPath = context.path(workerOut);
      mkdirSync(dirname(generatedPath), { recursive: true });
      writeFileSync(
        generatedPath,
        Formatter.format(
          ShellWorkerGenerator.generate({
            projectName: context.name,
            config,
            hasClient: parts.hasClient,
            hasHtml: parts.hasHtml,
            hasCss: parts.hasCss,
            serverEntryImport: resolveShellServerImport(workerOut, parts.serverEntry),
          }),
          workerOut,
          context.root,
        ),
      );

      const declarationsPath = context.path(ShellDeclarationsGenerator.path);
      mkdirSync(dirname(declarationsPath), { recursive: true });
      writeFileSync(
        declarationsPath,
        Formatter.format(
          ShellDeclarationsGenerator.generate({
            config,
            hasClient: parts.hasClient,
            hasHtml: parts.hasHtml,
            hasCss: parts.hasCss,
          }),
          ShellDeclarationsGenerator.path,
          context.root,
        ),
      );

      entry = generatedPath;
    }

    if (!entry) throw new Error("No server entry is configured.");

    const { build } = await import("vite-plus");
    const { sqlQueries } = await import("@kerpa/sql-mapper/vite");
    await build({
      root: context.root,
      configFile: false,
      plugins: [sqlQueries({ ...sqlOptions(config), root: context.root })],
      // A workerd worker is one embedded module: no bare specifier survives
      // to runtime, so every package import must be bundled. The externals
      // below are workerd `text` modules injected by the generated capnp.
      ssr: { noExternal: true, target: "webworker" },
      build: {
        ssr: entry,
        outDir: config.server?.outDir ?? "build",
        emptyOutDir: false,
        target: "esnext",
        minify: false,
        rollupOptions: {
          external: ShellWorkerGenerator.externalModules({
            config,
            hasClient: parts.hasClient,
            hasHtml: parts.hasHtml,
            hasCss: parts.hasCss,
          }),
          output: {
            entryFileNames: config.server?.fileName ?? "server.js",
            format: "esm",
          },
        },
      },
    });
  }
}
