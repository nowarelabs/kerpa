// Enforces the no-innerHTML rule across application source files.
//
// Templates and `BaseTemplate.patch()` own all DOM rendering; hand-written
// `.innerHTML =` or `.outerHTML =` assignments bypass directives and XSS safety.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import type {
  Invariant,
  InvariantContext,
  InvariantFinding,
  InvariantResult,
} from "./invariant.js";

export interface NoInnerHtmlOptions {
  /** Directory to scan, relative to project root. Defaults to `src`. */
  srcDir?: string;
  /** Relative file paths (POSIX style) exempted from the check. */
  ignore?: string[];
}

const PATTERN = /\.(?:innerHTML|outerHTML)\s*=/;

export class NoInnerHtmlCheck implements Invariant {
  readonly name = "no-inner-html";
  private readonly options: NoInnerHtmlOptions;

  constructor(options: NoInnerHtmlOptions = {}) {
    this.options = options;
  }

  run(context: InvariantContext): InvariantResult {
    const srcRoot = join(context.root, this.options.srcDir ?? "src");
    const ignored = new Set(this.options.ignore ?? []);
    const findings: InvariantFinding[] = [];
    let scanned = 0;

    if (existsSync(srcRoot)) {
      for (const file of walkSourceFiles(srcRoot)) {
        const rel = relative(context.root, file).replace(/\\/g, "/");
        if (ignored.has(rel)) continue;
        scanned += 1;

        const lines = readFileSync(file, "utf8").split("\n");
        for (let index = 0; index < lines.length; index += 1) {
          if (PATTERN.test(lines[index])) {
            findings.push({
              code: "no-inner-html",
              file: rel,
              line: index + 1,
              message:
                "Direct .innerHTML / .outerHTML assignment is disallowed; use a template directive.",
            });
          }
        }
      }
    }

    return {
      name: this.name,
      ok: findings.length === 0,
      summary:
        findings.length === 0
          ? `${scanned} source files clean (no innerHTML)`
          : `${findings.length} innerHTML ${findings.length === 1 ? "violation" : "violations"}`,
      findings,
    };
  }
}

function walkSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === "build") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkSourceFiles(full));
    } else if (/\.(?:[cm]?ts|[cm]?js)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      out.push(full);
    }
  }
  return out;
}
