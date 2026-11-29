// Lint the project with oxlint.
//
// oxlint reads its configuration from a file, so the `lint` block that Vite+
// keeps in `vite.config.ts` is written out for it first. Only the shape of the
// plugin list differs between the two; everything else passes through.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { consola } from "consola";

import { BaseCommand, type CommandArgs } from "../base.js";
import { loadViteConfig, type LintBlock } from "../config.js";
import type { ProjectContext } from "../context.js";
import { loadKerpaConfig } from "../project-config.js";
import { IgnoreFile } from "../quality/ignore-file.js";
import { Runner, shippedTool } from "../runner.js";

export class LintCommand extends BaseCommand {
  readonly description = "Lint the project with oxlint.";

  async run(context: ProjectContext, args: CommandArgs) {
    const { lint } = await loadViteConfig(context);
    const config = writeConfig(context, lint);
    const kerpaConfig = await loadKerpaConfig(context);

    consola.start("Linting");
    await IgnoreFile.run(context, kerpaConfig, (ignore) =>
      new Runner(context).exec(
        "oxlint",
        [...(config ? ["--config", config] : []), "--ignore-path", ignore, ...args._],
        // oxlint looks for its type checker in the project; Vite+ keeps the copy
        // it builds with, so point oxlint at that one.
        typeChecker(),
      ),
    );
  }
}

/** oxlint's own spelling of the `lint` block, written where oxlint can read it. */
function writeConfig(context: ProjectContext, lint: LintBlock | undefined): string | undefined {
  if (!lint) return undefined;

  const file = context.path("node_modules", ".cache", "kerpa", "oxlint.json");
  const config = {
    ...lint,
    jsPlugins: (lint.jsPlugins ?? []).map((plugin) =>
      typeof plugin === "string" ? plugin : plugin.specifier,
    ),
  };

  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  return file;
}

function typeChecker(): Record<string, string> | undefined {
  const tsgolint = shippedTool("oxlint-tsgolint", "tsgolint");
  return tsgolint ? { OXLINT_TSGOLINT_PATH: tsgolint } : undefined;
}
