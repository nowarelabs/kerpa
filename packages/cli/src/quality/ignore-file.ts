// The ignore list shared by `kerpa fmt` and `kerpa lint`.
//
// Build output, documentation output, caches and dependency trees are produced
// by tools, not authored source. A project's own `.gitignore`,
// `.prettierignore` and `.eslintignore` still apply, so the CLI writes one
// combined file instead of letting the formatter and the linter disagree about
// what is source.
//
// oxfmt and oxlint root ignore patterns at the directory that contains the
// ignore file, and reject `..`. The file therefore has to live at the project
// root: a copy under `node_modules/.cache` would silently stop matching
// anchored patterns such as `packages/*/dist/*`. It is removed again when the
// command finishes.

import { readFileSync, rmSync, writeFileSync } from "node:fs";

import type { ProjectContext } from "../context.js";
import type { KerpaConfig } from "../project-config.js";

export class IgnoreFile {
  /** Temporary file at the project root, so patterns stay project-relative. */
  static path(processId: number): string {
    return `.kerpa.ignore.${processId}`;
  }

  static async run<T>(
    context: ProjectContext,
    config: KerpaConfig,
    task: (file: string) => Promise<T>,
  ): Promise<T> {
    const path = IgnoreFile.path(process.pid);
    const file = context.path(path);
    writeFileSync(file, IgnoreFile.#content(context, config));

    try {
      // Tools run with the project root as their working directory. Passing the
      // path relative keeps both of them rooting patterns at the project root;
      // an absolute path makes oxlint read the patterns against the wrong base.
      return await task(path);
    } finally {
      rmSync(file, { force: true });
    }
  }

  static #content(context: ProjectContext, config: KerpaConfig): string {
    const project = IgnoreFile.#projectPatterns(context);
    const generated = IgnoreFile.#generatedPatterns(context, config);

    return `${[project, generated].filter(Boolean).join("\n")}\n`;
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
