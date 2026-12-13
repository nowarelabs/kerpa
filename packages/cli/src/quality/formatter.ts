// Generated source, formatted by the same tool `kerpa fmt` uses.
//
// An emitter writes the smallest correct text, which is not always the style
// oxfmt produces: a long literal stays on one line. Without this step
// `kerpa generate` and `kerpa fmt` fight over every long array, and
// `kerpa generate --check` reports files that are only unformatted.
//
// The formatter is optional. When Vite+ is not installed, generation still
// writes the emitter's bytes.

import { spawnSync } from "node:child_process";

import { shippedTool, vitePlusEnv } from "../runner.js";

const FORMATTED = /\.(?:[cm]?[jt]sx?|json|jsonc)$/;

export class Formatter {
  /** Format one generated file's content, leaving unsupported files alone. */
  static format(content: string, path: string, root: string): string {
    if (!FORMATTED.test(path)) return content;

    const bin = shippedTool("oxfmt");
    if (bin === undefined) return content;

    const result = spawnSync(bin, ["--stdin-filepath", path], {
      cwd: root,
      input: content,
      encoding: "utf8",
      env: { ...process.env, ...vitePlusEnv() },
    });

    if (result.status !== 0) return content;
    return typeof result.stdout === "string" && result.stdout !== "" ? result.stdout : content;
  }
}
