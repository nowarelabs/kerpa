// The single planner every generated service imports.
//
// The module is the seam between generated tables and application policy:
// normalisers and blocked writes are configured here once, and services never
// read the application's configuration directly.

import { Paths } from "./Paths.js";
import { Emitter } from "./Emitter.js";
import type { GeneratedFile } from "./types.js";

export class PlannerEmitter extends Emitter {
  emit(): GeneratedFile[] {
    const blocked = Object.entries(this.config.blockedWrites)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([table, operations]) => [table, this.stringList(operations)] as [string, string]);

    const normalisers = Paths.relativeSpecifier(
      this.config.layout.plannerFile,
      this.config.layout.normalisersFile,
    );

    const content = `${this.banner("The single planner every generated service uses.")}import { Planner, type PlannerOptions } from "${this.config.backendImport}";
import { normalisers } from "${normalisers}";

export const plannerOptions: PlannerOptions = {
  normalisers,
  blockedWrites: ${this.record(blocked)},${
    this.config.scoping !== undefined && this.config.scoping.required !== false
      ? "\n  requireScope: true,"
      : ""
  }
};

export const planner = new Planner(plannerOptions);
`;

    return [{ path: this.config.layout.plannerFile, content }];
  }
}
