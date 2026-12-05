// The Worker entry.
//
// The asset shell (`kerpa shell`) handles `/config.json`, `/healthz` and static
// files; this file is the backend the shell forwards `/api` to. It is created
// once and never overwritten, so a project can add routes, sweep handlers or
// Durable Object exports without fighting the generator.

import { Emitter } from "./Emitter.js";
import { Paths } from "./Paths.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";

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
      ? `new Api(db, env as unknown as ${runtime!.name})`
      : "new Api(db)";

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
${runtimeImport}import { databaseFor } from "./services/database.ts";

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname !== "/api") {
      return new Response("not found", { status: 404 });
    }

    const db = await databaseFor(env);
    try {
      return await newWorkersRpcResponse(request, ${apiArguments});
    } finally {
      db.close();
    }
  },
} satisfies ExportedHandler<Env>;
`;

    return [{ path: this.config.layout.serverEntryFile, content, mode: "create" }];
  }
}
