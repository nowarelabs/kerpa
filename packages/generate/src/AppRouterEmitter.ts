// The path router for the generated Durable Object app client.
//
// Each configured read and operation is routed to the matching method on the
// Cap'n Web root, so a browser only needs the generated path list.

import { AppShape } from "./AppShape.js";
import { Emitter } from "./Emitter.js";
import { Paths } from "./Paths.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";

export class AppRouterEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly app: AppShape,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    const api = Paths.relativeSpecifier(this.config.layout.appRouterFile, this.config.layout.appApiFile);
    const routes: Array<{ path: string; method: string; args: string }> = [
      ...this.app.reads.map((read) => ({ path: read.path, method: read.name, args: "root.${method}(input as any)" })),
      ...this.app.operations.map((operation) => ({
        path: operation.path,
        method: operation.name,
        args: "root.${method}(input as any)",
      })),
    ];
    if (this.app.presence !== undefined) {
      routes.push(
        { path: "presence.join", method: "presenceJoin", args: "root.${method}(input as any)" },
        { path: "presence.heartbeat", method: "presenceHeartbeat", args: "root.${method}(input as any)" },
        { path: "presence.leave", method: "presenceLeave", args: "root.${method}(input as any)" },
        { path: "presence.list", method: "presenceList", args: "root.${method}()" },
      );
    }
    if (this.app.staging !== undefined) {
      routes.push(
        { path: "staging.page", method: "stagingPage", args: "root.${method}(input as any)" },
        { path: "staging.ack", method: "ackStaged", args: "root.${method}(input as any)" },
        { path: "staging.sunset", method: "sunsetStaged", args: "root.${method}(input as any)" },
      );
    }

    const pathList = routes.map((route) => `  ${JSON.stringify(route.path)},`).join("\n");
    const routeLines = routes
      .map(
        (route) =>
          `  .route(${JSON.stringify(route.path)}, (root, [input]) => ${route.args.replace("${method}", route.method)})`,
      )
      .join("\n");

    const content = `${this.banner("Generated routes for the app client router.")}import { PathRouter } from "@kerpa/client";

import type { GeneratedApi } from ${JSON.stringify(api)};

/** Every dotted path the generated app client may call. */
export const appPaths = [
${pathList}
] as const;

/** A router that dispatches every generated app path. */
export function createAppRouter(): PathRouter<GeneratedApi> {
  return new PathRouter<GeneratedApi>()
${routeLines};
}
`;
    return [{ path: this.config.layout.appRouterFile, content }];
  }
}
