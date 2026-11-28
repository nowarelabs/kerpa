// The ignore list shared by `kerpa fmt` and `kerpa lint`.
//
// Build output, documentation output, caches and dependency trees are produced
// by tools, not authored source. A project's own `.gitignore`,
// `.prettierignore` and `.eslintignore` still apply, so the CLI writes one
// combined file instead of letting the formatter and the linter disagree about
// what is source.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import type { ProjectContext } from "../context.js";
import type { KerpaConfig } from "../project-config.js";

export class IgnoreFile {
  /** Written under the cache directory so it never appears in a project's source. */
  static readonly path = "node_modules/.cache/kerpa/source.ignore";

  static write(context: ProjectContext, config: KerpaConfig = {}): string {
    const file = context.path(IgnoreFile.path);
    mkdirSync(dirname(file), { recursive: true });

    const project = IgnoreFile.#projectPatterns(context);
    const generated = IgnoreFile.#generatedPatterns(context, config);

    writeFileSync(file, `${[project, generated].filter(Boolean).join("\n")}\n`);
    return file;
  }

  static #projectPatterns(context: ProjectContext): string {
    const names = [".gitignore", ".prettierignore", ".eslintignore"];
    return names
      .filter((name) => context.has(name))
      .map((name) => readFileSync(context.path(name), "utf8").trimEnd())
      .join("\n");
  }

  static #generatedPatterns(context: ProjectContext, config: KerpaConfig): string {
    const directories = new Set<string>([
      ".kerpa/",
      "node_modules/",
      "build/",
      "dist/",
      "coverage/",
    ]);

    for (const configured of [
      config.client?.outDir,
      config.server?.outDir,
      config.docs?.out,
      context.has("typedoc.json") ? "docs" : undefined,
    ]) {
      if (configured) directories.add(IgnoreFile.#directory(configured));
    }

    return [...directories].join("\n");
  }

  static #directory(path: string): string {
    return path.endsWith("/") ? path : `${path}/`;
  }
}
