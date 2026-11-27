import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

import type {
  Invariant,
  InvariantContext,
  InvariantFinding,
  InvariantResult,
} from "./invariant.js";

export interface CellExportOptions {
  cellsDir?: string;
  cellBarrel?: string;
  workerEntry?: string;
  capnpFile?: string;
}

export class CellExportCheck implements Invariant {
  readonly name = "cell-exports";
  private readonly options: CellExportOptions;

  constructor(options: CellExportOptions = {}) {
    this.options = options;
  }

  run(context: InvariantContext): InvariantResult {
    const findings: InvariantFinding[] = [];
    const cellsDir = this.options.cellsDir ?? "src/cells";
    const cellsPath = join(context.root, cellsDir);
    if (!existsSync(cellsPath)) {
      return { name: this.name, ok: true, summary: "No cells found", findings };
    }

    const cellFiles = walkFiles(cellsPath).filter((file) => file.endsWith(".cell.ts"));
    const barrelRel = this.options.cellBarrel ?? join(cellsDir, "index.ts");
    const barrelPath = join(context.root, barrelRel);
    const barrelSource = existsSync(barrelPath) ? readFileSync(barrelPath, "utf8") : undefined;
    const capnpRel = this.options.capnpFile ?? "workerd.capnp";
    const capnpPath = join(context.root, capnpRel);
    const capnpSource = existsSync(capnpPath) ? readFileSync(capnpPath, "utf8") : "";
    const namespaces = /durableObjectNamespaces\s*=\s*\[([\s\S]*?)\]/.exec(capnpSource)?.[1] ?? "";
    const bindings = /bindings\s*=\s*\[([\s\S]*?)\]/.exec(capnpSource)?.[1] ?? "";
    const workerSource = this.options.workerEntry
      ? readFileIfExists(join(context.root, this.options.workerEntry))
      : undefined;

    for (const file of cellFiles) {
      const rel = relative(context.root, file);
      const source = readFileSync(file, "utf8");
      const classes = [
        ...source.matchAll(/export\s+class\s+([A-Za-z_$][\w$]*)\s+extends\s+(?:CellBase|Cell)\b/g),
      ];
      if (classes.length === 0) {
        findings.push({
          code: "missing-cell-export",
          file: rel,
          message: "Cell file must export a class extending CellBase or Cell.",
        });
        continue;
      }

      for (const match of classes) {
        const className = match[1]!;
        if (!barrelSource || !exportsClass(barrelSource, className)) {
          findings.push({
            code: "missing-cell-barrel-export",
            file: barrelRel,
            message: `${barrelRel} must export ${className}.`,
          });
        }
        if (!namespaces.includes(`className = ${JSON.stringify(className)}`)) {
          findings.push({
            code: "missing-cell-namespace",
            file: capnpRel,
            message: `${capnpRel} must declare ${className} in durableObjectNamespaces.`,
          });
        }
        if (
          !bindings.includes("durableObjectNamespace") ||
          !bindings.includes(`className = ${JSON.stringify(className)}`)
        ) {
          findings.push({
            code: "missing-cell-binding",
            file: capnpRel,
            message: `${capnpRel} must bind a durableObjectNamespace for ${className}.`,
          });
        }
        if (
          workerSource !== undefined &&
          !importsBarrel(workerSource, this.options.workerEntry!, barrelRel)
        ) {
          findings.push({
            code: "missing-worker-cell-export",
            file: this.options.workerEntry,
            message: `Worker entry must re-export the cell barrel ${barrelRel}.`,
          });
        }
      }
    }

    return {
      name: this.name,
      ok: findings.length === 0,
      summary:
        findings.length === 0
          ? `${cellFiles.length} ${cellFiles.length === 1 ? "cell" : "cells"} verified`
          : `${findings.length} cell/export ${findings.length === 1 ? "issue" : "issues"}`,
      findings,
    };
  }
}

function exportsClass(source: string, className: string): boolean {
  const escaped = className.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return (
    new RegExp(`export\\s*(?:type\\s*)?\\{[^}]*\\b${escaped}\\b[^}]*\\}`).test(source) ||
    /export\s*\*/.test(source)
  );
}

function importsBarrel(source: string, workerEntry: string, barrelRel: string): boolean {
  const withoutExtension = barrelRel.replace(/\.ts$/, "");
  const rel = relative(dirname(workerEntry), withoutExtension).replaceAll("\\", "/");
  const candidates = new Set([
    rel,
    `${rel}.js`,
    rel.startsWith(".") ? rel : `./${rel}`,
    rel.startsWith(".") ? `${rel}.js` : `./${rel}.js`,
  ]);
  return [...candidates].some((specifier) => source.includes(`from ${JSON.stringify(specifier)}`));
}

function readFileIfExists(path: string): string | undefined {
  return existsSync(path) ? readFileSync(path, "utf8") : undefined;
}

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}
