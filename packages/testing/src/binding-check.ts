// Validates `workerd.capnp` bindings, embedded modules, and worker `Env` / cell exports.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type {
  Invariant,
  InvariantContext,
  InvariantFinding,
  InvariantResult,
} from "./invariant.js";

export interface ExpectedBinding {
  name: string;
}

export interface BindingCheckOptions {
  capnpFile?: string;
  serverEntry?: string;
  bindings?: ExpectedBinding[];
  modules?: string[];
}

export class BindingCheck implements Invariant {
  readonly name = "bindings-and-exports";
  private readonly options: BindingCheckOptions;

  constructor(options: BindingCheckOptions = {}) {
    this.options = options;
  }

  run(context: InvariantContext): InvariantResult {
    const findings: InvariantFinding[] = [];
    const capnpRel = this.options.capnpFile ?? "workerd.capnp";
    const capnpPath = join(context.root, capnpRel);

    const capnpBindings = new Set<string>();
    const capnpModules = new Set<string>();

    if (existsSync(capnpPath)) {
      const source = readFileSync(capnpPath, "utf8");
      for (const match of source.matchAll(/bindings\s*=\s*\[([\s\S]*?)\]/g)) {
        for (const nameMatch of match[1].matchAll(/name\s*=\s*"([^"]+)"/g)) {
          capnpBindings.add(nameMatch[1]);
        }
      }
      for (const match of source.matchAll(/modules\s*=\s*\[([\s\S]*?)\]/g)) {
        for (const nameMatch of match[1].matchAll(/name\s*=\s*"([^"]+)"/g)) {
          capnpModules.add(nameMatch[1]);
        }
      }

      for (const binding of this.options.bindings ?? []) {
        if (!capnpBindings.has(binding.name)) {
          findings.push({
            code: "missing-capnp-binding",
            file: capnpRel,
            message: `Binding "${binding.name}" declared in config is missing from ${capnpRel}.`,
          });
        }
      }

      for (const mod of this.options.modules ?? []) {
        if (!capnpModules.has(mod)) {
          findings.push({
            code: "missing-capnp-module",
            file: capnpRel,
            message: `Module "${mod}" is missing from ${capnpRel}.`,
          });
        }
      }
    }

    if (this.options.serverEntry) {
      const serverPath = join(context.root, this.options.serverEntry);
      if (!existsSync(serverPath)) {
        findings.push({
          code: "missing-server-entry",
          file: this.options.serverEntry,
          message: `Declared server entry "${this.options.serverEntry}" does not exist.`,
        });
      } else {
        const serverSource = readFileSync(serverPath, "utf8");
        if (!/export\s+default\b/.test(serverSource)) {
          findings.push({
            code: "missing-worker-default-export",
            file: this.options.serverEntry,
            message: `Worker entry "${this.options.serverEntry}" must have a default export.`,
          });
        }
        // If `interface Env` is declared, verify all config bindings appear in it.
        const envMatch = serverSource.match(/interface\s+Env\s*\{([\s\S]*?)\}/);
        if (envMatch && this.options.bindings) {
          for (const binding of this.options.bindings) {
            const propRe = new RegExp(`\\b${binding.name}\\b`);
            if (!propRe.test(envMatch[1])) {
              findings.push({
                code: "missing-env-binding",
                file: this.options.serverEntry,
                message: `Binding "${binding.name}" is missing from Env in ${this.options.serverEntry}.`,
              });
            }
          }
        }
      }
    }

    return {
      name: this.name,
      ok: findings.length === 0,
      summary:
        findings.length === 0
          ? "Bindings and worker exports verified"
          : `${findings.length} binding/export ${findings.length === 1 ? "issue" : "issues"}`,
      findings,
    };
  }
}
