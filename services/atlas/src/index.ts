// The Worker entry: serves the RPC API over Cap'n Web.
//
// The asset shell handles `/`, `/app.css`, `/config.json` and `/healthz`; every
// other route lands here. `kerpa generate` never overwrites this file.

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
      return await newWorkersRpcResponse(request, new Api(db, null));
    } finally {
      if (request.headers.get("upgrade") !== "websocket") db.close();
    }
  },
} satisfies ExportedHandler<Env>;
