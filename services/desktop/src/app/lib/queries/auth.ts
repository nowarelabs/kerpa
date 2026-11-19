import { BaseQuery, type QueryOptions } from "@kerpa/core";

import type { Auth } from "../../../shared/types.ts";
import type { KerpaRpc } from "../api.ts";

/** Reads the session that authorizes the current connection. */
export class AuthQuery extends BaseQuery<Auth> {
  readonly #rpc: KerpaRpc;

  constructor(rpc: KerpaRpc, options: QueryOptions<Auth> = {}) {
    super({ key: "auth", ...options });
    this.#rpc = rpc;
  }

  protected fetch(): Promise<Auth> {
    return this.#rpc.require((rpc) => rpc.auth());
  }
}
