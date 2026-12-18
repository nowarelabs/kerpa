// The Worker entry for a local SQLite application.
//
// It connects the single loopback database and hands `/api` to the generated
// Cap'n Web root. Created once so a project can add routes or handlers.

import { AppShape } from "./AppShape.js";
import { Emitter } from "./Emitter.js";
import { Paths } from "./Paths.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";

export class LocalWorkerEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly app: AppShape,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    const file = this.config.layout.serverEntryFile;
    const api = Paths.relativeSpecifier(file, this.config.layout.appApiIndexFile);
    const database = this.config.localSqlite.databaseIndexFile ?? "src/services/database.ts";
    const content = `// The Worker entry: serves the generated RPC API over Cap'n Web.
//
// \`databaseFor\` comes from ${database}. \`kerpa generate\` never overwrites this file.

import { newWorkersRpcResponse } from "capnweb";

import { Api } from ${JSON.stringify(api)};
import { databaseFor } from ${JSON.stringify(Paths.relativeSpecifier(file, database))};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api") {
      const db = databaseFor(env);
      try {
        return await newWorkersRpcResponse(request, new Api(db));
      } finally {
        if (request.headers.get("upgrade") !== "websocket") db.close();
      }
    }

    if (url.pathname === "/healthz") {
      return Response.json({ ok: true });
    }

    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
`;
    return [{ path: file, content, mode: "create" }];
  }
}
