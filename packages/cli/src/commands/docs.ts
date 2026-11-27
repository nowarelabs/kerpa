import { consola } from "consola";

import { BaseCommand } from "../base.js";
import type { ProjectContext } from "../context.js";
import { loadKerpaConfig } from "../project-config.js";
import { Runner } from "../runner.js";
import { resolveProjectParts } from "../shell/resolve.js";

export class DocsCommand extends BaseCommand {
  readonly description = "Build the TypeDoc API pages.";

  async run(context: ProjectContext) {
    const kerpaConfig = await loadKerpaConfig(context);
    const parts = resolveProjectParts(context, kerpaConfig);

    if (!parts.hasDocs) {
      consola.info("Skipping docs build (no typedoc.json or docs.enabled is false).");
      return;
    }

    const config = context.config<{ out?: string }>(parts.docsConfig);
    if (!config) throw new Error(`No ${parts.docsConfig} in ${context.root}.`);

    // The vendored fork owns how it is bundled; importing the script keeps one
    // definition of it instead of a second copy here.
    consola.start("Building the TypeDoc fork");
    await import("@kerpa/typedoc/scripts/build-kerpa.mjs");

    await new Runner(context).exec("typedoc");
    consola.success(`API pages written to ${config.out ?? kerpaConfig.docs?.out ?? "docs"}`);
  }
}
