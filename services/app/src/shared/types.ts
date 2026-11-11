import type { RpcTarget } from "capnweb";

// Cap'n Web surface shared by the browser client and the workerd server.
// The server implements this interface; the client consumes it as an RPC stub.
export interface Api extends RpcTarget {
  ping(): string;
}

// Shape of the runtime configuration served at /config.json.
export interface Config {
  backendUrl: string;
}

// Bindings provided to the workerd server.
export interface Env {
  BACKEND_URL: string;
}
