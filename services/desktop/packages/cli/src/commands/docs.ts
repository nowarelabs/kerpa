import { consola } from "consola";

import { BaseCommand } from "../base.js";
import type { ProjectContext } from "../context.js";
import { Runner } from "../runner.js";

export class DocsCommand extends BaseCommand {
  readonly description = "Build the TypeDoc API pages.";

  async run(context: ProjectContext) {
    const config = context.config<{ out?: string }>("typedoc.json");
    if (!config) throw new Error(`No typedoc.json in ${context.root}.`);

    // The vendored fork owns how it is bundled; importing the script keeps one
    // definition of it instead of a second copy here.
    consola.start("Building the TypeDoc fork");
    await import("@kerpa/typedoc/scripts/build-kerpa.mjs");

    await new Runner(context).exec("typedoc");
    consola.success(`API pages written to ${config.out ?? "docs"}`);
  }
}
