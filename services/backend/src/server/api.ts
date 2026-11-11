import { RpcTarget } from "capnweb";

import type { Api, ServiceInfo } from "../shared/types.ts";

const SERVICE_NAME = "backend";
// Keep in sync with the `version` field in package.json.
const SERVICE_VERSION = "0.1.0";
const startedAt = Date.now();

// Server implementation of the Cap'n Web contract in src/shared/types.ts.
// Add domain methods to Api first, then implement them here; the `/api` route
// in server/index.ts exposes this object over HTTP batch or WebSocket.
export class ApiImpl extends RpcTarget implements Api {
  ping(): string {
    return "pong";
  }

  echo(message: string): string {
    return message;
  }

  getServiceInfo(): ServiceInfo {
    return {
      name: SERVICE_NAME,
      version: SERVICE_VERSION,
      startedAt,
    };
  }
}
