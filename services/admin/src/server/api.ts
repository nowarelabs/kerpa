import { RpcTarget } from "capnweb";

import type { Api } from "../shared/types.ts";

// Root of the service's Cap'n Web surface. Add domain methods here; the
// `/api` route in server/index.ts exposes this object over WebSocket.
export class ApiImpl extends RpcTarget implements Api {
  ping(): string {
    return "pong";
  }
}
