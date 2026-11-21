import { BaseQuery, type QueryOptions } from "@kerpa/core";

import { KerpaRpc } from "../api.ts";

/** Liveness probe for the backend RPC session. */
export class PingQuery extends BaseQuery<string> {
  readonly #rpc: KerpaRpc;

  constructor(rpc: KerpaRpc = new KerpaRpc(), options: QueryOptions<string> = {}) {
    super({ key: "ping", ...options });
    this.#rpc = rpc;
  }

  protected override fetch(): Promise<string> {
    return this.#rpc.require((rpc) => rpc.ping());
  }
}
