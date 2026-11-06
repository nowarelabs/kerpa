import { RpcTarget } from "capnweb";

// Root of the service's Cap'n Web surface. Add domain methods here; the
// `/api` route in server/index.ts exposes this object over WebSocket.
export class Api extends RpcTarget {
  ping(): string {
    return "pong";
  }
}
