// The Worker entry.
//
// The asset shell (`kerpa shell`) handles `/config.json`, `/healthz` and static
// files; this file is the backend the shell forwards `/api` to. It is created
// once and never overwritten, so a project can add routes, sweep handlers or
// Durable Object exports without fighting the generator.
//
// `worker` in `kerpa.config.ts` only decides what the first version contains.
// The file is the project's after that.

import { Emitter } from "./Emitter.js";
import { Paths } from "./Paths.js";
import type { GeneratedFile, ResolvedConfig, WorkerRouteConfig } from "./types.js";

export class ServerEmitter extends Emitter {
  emit(): GeneratedFile[] {
    const runtime = this.config.capabilityRuntime;
    const usesRuntime =
      runtime !== undefined &&
      this.config.capabilities.some((capability) =>
        capability.methods.some((method) => method.runtime === true),
      );
    const runtimeImport = !usesRuntime
      ? ""
      : `import type { ${runtime!.name} } from "${Paths.relativeSpecifier(
          this.config.layout.serverEntryFile,
          runtime!.module,
        )}";\n`;
    const apiArguments = usesRuntime
      ? `new Api(db, env as unknown as ${runtime!.name}, scope)`
      : "new Api(db, scope)";

    const worker = this.config.worker;
    const scopeImport =
      worker?.scope === undefined
        ? ""
        : `import { ${worker.scope.exportName ?? "resolveScope"} } from "${Paths.relativeSpecifier(
            this.config.layout.serverEntryFile,
            worker.scope.module,
          )}";\n`;
    const scopeCall =
      worker?.scope === undefined
        ? "null"
        : `await ${worker.scope.exportName ?? "resolveScope"}(request, env)`;

    const routeImports =
      worker?.routes
        ?.filter((route) => route.handler !== undefined)
        .map(
          (route, index) =>
            `import { ${route.exportName ?? "handle"} as route${index} } from "${Paths.relativeSpecifier(
              this.config.layout.serverEntryFile,
              route.handler!,
            )}";`,
        )
        .join("\n") ?? "";

    const routes = worker?.routes ?? [];
    const routeTable =
      routes.length === 0
        ? ""
        : `\nconst ROUTES: Array<{
  path: string;
  method: string;
  handler: (request: Request, env: Env) => Promise<Response>;
}> = [
${routes
  .map((route, index) =>
    route.handler === undefined
      ? `  { path: ${JSON.stringify(route.path)}, method: ${JSON.stringify(route.method ?? "ANY")}, handler: async () => new Response("not implemented", { status: 501 }) },`
      : `  { path: ${JSON.stringify(route.path)}, method: ${JSON.stringify(route.method ?? "ANY")}, handler: route${index} },`,
  )
  .join("\n")}
];
`;

    const routeDispatch =
      routes.length === 0
        ? ""
        : `\n    for (const route of ROUTES) {
      if (url.pathname === route.path && (route.method === "ANY" || route.method === request.method)) {
        return route.handler(request, env);
      }
    }
`;

    const scheduled = worker?.scheduled ?? [];
    const scheduledImports = scheduled
      .map(
        (handler, index) =>
          `import { ${handler.exportName ?? "handleScheduled"} as scheduled${index} } from "${Paths.relativeSpecifier(
            this.config.layout.serverEntryFile,
            handler.module,
          )}";`,
      )
      .join("\n");
    const scheduledExport =
      scheduled.length === 0
        ? ""
        : `\nexport async function scheduled(
  controller: ScheduledController,
  env: Env,
  ctx: ExecutionContext,
): Promise<void> {
  await Promise.all([
${scheduled.map((_, index) => `    scheduled${index}(controller, env, ctx),`).join("\n")}
  ]);
}
`;

    const cells = worker?.cells ?? [];
    const cellExports = cells
      .map(
        (cell) =>
          `export { ${cell.className} } from "${Paths.relativeSpecifier(
            this.config.layout.serverEntryFile,
            cell.module,
          )}";`,
      )
      .join("\n");

    const closeDatabase = worker?.closeDatabase ?? true;
    const cors = worker?.cors ?? false;
    const corsHeaders = cors
      ? `\n        headers: {
          "access-control-allow-origin": request.headers.get("origin") ?? "*",
          "access-control-allow-headers": "content-type, authorization",
          "access-control-allow-methods": "POST, OPTIONS",
        },`
      : "";
    const corsPreflight = cors
      ? `\n    if (request.method === "OPTIONS" && url.pathname === "/api") {
      return new Response(null, { status: 204${corsHeaders} });
    }\n`
      : "";

    const content = `// The Worker entry: serves the RPC API over Cap'n Web.
//
// \`databaseFor\` lives in \`./services/database.ts\`. Implement it for your
// runtime (D1, a local SQLite file, a service binding, …) and return a
// \`@kerpa/backend\` \`Database\`. See the pos-backend reference for a full
// driver example.
//
// \`kerpa generate\` never overwrites this file.

import { newWorkersRpcResponse } from "capnweb";
import { env } from "cloudflare:workers";

import { Api } from "./api.ts";
${runtimeImport}${scopeImport}${routeImports}${routeImports === "" ? "" : "\n"}${scheduledImports}${scheduledImports === "" ? "" : "\n"}import { databaseFor } from "./services/database.ts";

${cellExports}${cellExports === "" ? "" : "\n"}${routeTable}${scheduledExport}
export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
${corsPreflight}${routeDispatch}
    if (url.pathname !== "/api") {
      return new Response("not found", { status: 404 });
    }

    const db = await databaseFor(env);
    const scope = ${scopeCall};
    try {
      const response = await newWorkersRpcResponse(request, ${apiArguments});
      return ${cors ? "withCors(response, request)" : "response"};
    } finally {
      if (${closeDatabase ? 'request.headers.get("upgrade") !== "websocket"' : "true"}) db.close();
    }
  },${scheduled.length === 0 ? "" : "\n  scheduled,"}
} satisfies ExportedHandler<Env>;
${cors ? `\nfunction withCors(response: Response, request: Request): Response {
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", request.headers.get("origin") ?? "*");
  return new Response(response.body, { status: response.status, headers });
}\n` : ""}
`;

    return [{ path: this.config.layout.serverEntryFile, content, mode: "create" }];
  }
}

/** Kept for callers that want to validate a route before generating. */
export function routePath(route: WorkerRouteConfig): string {
  return route.path;
}
