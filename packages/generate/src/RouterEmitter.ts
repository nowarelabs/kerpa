// The client router for generated dotted paths.
//
// The generated client calls `"<table>.<operation>"`, `"queries.<method>"` and
// `"<capability>.<method>"`. This emitter writes that path list once, so an
// application does not hand-maintain a `PathRouter` table.

import { capabilityEntries } from "./CapabilityEntries.js";
import { Emitter } from "./Emitter.js";
import { Paths } from "./Paths.js";
import { exposedQueryEntries } from "./QueryEntries.js";
import { TableOperations } from "./TableOperations.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";
import type { TableShape } from "./TableShape.js";

export class RouterEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly shapes: readonly TableShape[],
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    const paths: string[] = [];

    for (const shape of this.shapes.filter((candidate) => candidate.supportsQuery)) {
      for (const operation of TableOperations.names(shape)) {
        paths.push(this.path(`${shape.table.name}.${operation}`));
      }
    }
    for (const entry of exposedQueryEntries(this.config.queries)) {
      paths.push(this.path(`queries.${entry.method}`));
    }
    for (const entry of capabilityEntries(this.config.capabilities)) {
      for (const method of entry.methods) {
        paths.push(this.path(`${entry.getter}.${method.descriptor.method}`));
      }
    }

    const api = Paths.relativeSpecifier(this.config.layout.routerFile, this.config.layout.apiFile);
    const content = `${this.banner("Generated dotted paths for the client router.")}import { PathRouter } from "@kerpa/client";

import type { GeneratedApi } from "${api}";

/** Every dotted path the generated client may call. */
export const apiPaths = [
${paths.map((path) => `  ${JSON.stringify(path)},`).join("\n")}
] as const;

/** A router that dispatches every generated path without a handwritten table. */
export function createPathRouter(): PathRouter<GeneratedApi> {
  return new PathRouter<GeneratedApi>().routeGenerated(apiPaths);
}
`;

    return [{ path: this.config.layout.routerFile, content }];
  }

  private path(path: string): string {
    return this.config.clientPrefix === "" ? path : `${this.config.clientPrefix}.${path}`;
  }
}
