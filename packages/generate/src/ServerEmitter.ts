// The Worker entry.
//
// The asset shell (`kerpa shell`) handles `/config.json`, `/healthz` and static
// files; this file is the backend the shell forwards `/api` to. It is created
// once and never overwritten, so a project can add routes, sweep handlers or
// Durable Object exports without fighting the generator.

import { Emitter } from "./Emitter.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";

export class ServerEmitter extends Emitter {
  emit(): GeneratedFile[] {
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
import { databaseFor } from "./services/database.ts";

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname !== "/api") {
      return new Response("not found", { status: 404 });
    }

    const db = await databaseFor(env);
    try {
      return await newWorkersRpcResponse(request, new Api(db));
    } finally {
      db.close();
    }
  },
} satisfies ExportedHandler<Env>;
`;

    return [{ path: this.config.layout.serverEntryFile, content, mode: "create" }];
  }
}
