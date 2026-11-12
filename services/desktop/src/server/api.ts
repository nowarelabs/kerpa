import { RpcTarget } from "capnweb";

import type {
  Api,
  Auth,
  Dataset,
  Envelope,
  ServiceInfo,
} from "../shared/types.ts";

const SERVICE_NAME = "desktop";
// Keep in sync with the `version` field in package.json.
const SERVICE_VERSION = "0.1.0";
const startedAt = Date.now();
// Placeholder store until the backend owns sessions and store data.
const DEFAULT_STORE_ID = "default";

// Server implementation of the Cap'n Web contract in src/shared/types.ts.
// Add domain methods to Api first, then implement them here; the `/api` route
// in server/index.ts exposes this object over HTTP batch or WebSocket.
export class ApiImpl extends RpcTarget implements Api {
  ping(): Envelope<string> {
    return { ok: true, value: "pong" };
  }

  echo(message: string): Envelope<string> {
    return { ok: true, value: message };
  }

  getServiceInfo(): Envelope<ServiceInfo> {
    return {
      ok: true,
      value: {
        name: SERVICE_NAME,
        version: SERVICE_VERSION,
        startedAt,
      },
    };
  }

  auth(): Envelope<Auth> {
    return { ok: true, value: { session: { storeId: DEFAULT_STORE_ID } } };
  }

  loadDataset(storeId: string): Envelope<Dataset> {
    return { ok: true, value: { storeId } };
  }
}
