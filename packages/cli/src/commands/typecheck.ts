import { existsSync } from "node:fs";

import { consola } from "consola";

import { BaseCommand, type CommandArgs } from "../base.js";
import type { ProjectContext } from "../context.js";
import { Runner } from "../runner.js";
import { TypesCommand } from "./types.js";

/**
 * Generated template and SQL declarations come first because they are input to
 * the check: `tsc` has to see those contracts before checking their consumers.
 *
 * A full-stack project has two compiler configs: the Worker (workerd globals)
 * and the browser app (DOM globals). The two sets of globals conflict, so
 * `tsconfig.app.json` is checked after `tsconfig.json` when it exists.
 */
export class TypecheckCommand extends BaseCommand {
  readonly description = "Type-check the project, sources, templates and SQL together.";

  async run(context: ProjectContext, args: CommandArgs) {
    await new TypesCommand().run(context, args);

    const runner = new Runner(context);
    const projects = ["tsconfig.json", "tsconfig.app.json"].filter((project) =>
      existsSync(context.path(project)),
    );

    for (const project of projects) {
      consola.start(`Type-checking ${project}`);
      await runner.exec("tsc", ["--noEmit", "--runExternalCode", "-p", project]);
    }
  }
}
