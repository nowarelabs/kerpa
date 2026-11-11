import type { RpcTarget } from "capnweb";

// Cap'n Web surface shared by the browser client and the workerd server.
// The server implements this interface; the client consumes it as an RPC stub.
export interface Api extends RpcTarget {
  ping(): string;
}
