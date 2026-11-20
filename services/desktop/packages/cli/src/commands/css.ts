import { consola } from "consola";

import { BaseCommand } from "../base.js";
import type { ProjectContext } from "../context.js";
import { Runner } from "../runner.js";

export class CssCommand extends BaseCommand {
  readonly description = "Compile the Tailwind stylesheet into build/tailwind.css.";

  async run(context: ProjectContext) {
    consola.start("Building the stylesheet");
    await new Runner(context).exec("tailwindcss", [
      "-i",
      "src/styles/tailwind.css",
      "-o",
      "build/tailwind.css",
    ]);
  }
}
