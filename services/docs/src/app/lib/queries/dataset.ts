import { BaseQuery, type QueryOptions } from "@kerpa/core";

import type { Dataset } from "../../../shared/types.ts";
import type { KerpaRpc } from "../api.ts";

/** Reads one store's read model from the backend API. */
export class DatasetQuery extends BaseQuery<Dataset> {
  readonly storeId: string;
  readonly #rpc: KerpaRpc;

  constructor(rpc: KerpaRpc, storeId: string, options: QueryOptions<Dataset> = {}) {
    super({ key: `dataset:${storeId}`, initialData: { storeId }, ...options });
    this.#rpc = rpc;
    this.storeId = storeId;
  }

  protected fetch(): Promise<Dataset> {
    const storeId = this.storeId;
    return this.#rpc.require((rpc) => rpc.loadDataset(storeId));
  }
}
