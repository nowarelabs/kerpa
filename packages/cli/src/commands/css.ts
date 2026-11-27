import { consola } from "consola";

import { BaseCommand } from "../base.js";
import type { ProjectContext } from "../context.js";
import { loadKerpaConfig } from "../project-config.js";
import { Runner } from "../runner.js";
import { resolveProjectParts } from "../shell/resolve.js";

export class CssCommand extends BaseCommand {
  readonly description = "Compile the Tailwind stylesheet into build/tailwind.css.";

  async run(context: ProjectContext) {
    const config = await loadKerpaConfig(context);
    const parts = resolveProjectParts(context, config);

    if (!parts.hasCss || !parts.cssInput) {
      consola.info("Skipping CSS build (no css.input or src/styles/tailwind.css).");
      return;
    }

    consola.start("Building the stylesheet");
    await new Runner(context).exec("tailwindcss", [
      "-i",
      parts.cssInput,
      "-o",
      parts.cssOutput,
    ]);
  }
}
