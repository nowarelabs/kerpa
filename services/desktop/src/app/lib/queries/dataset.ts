import type { Dataset } from "../../../shared/types.ts";
import { BaseQuery } from "./base.ts";

/** Reads a store's read model from the backend API. */
export class DatasetQuery extends BaseQuery {
  /**
   * @param storeId - Store whose dataset should be loaded.
   * @returns The dataset, or null when the backend is unreachable.
   */
  load(storeId: string): Promise<Dataset | null> {
    return this.read((rpc) => rpc.loadDataset(storeId));
  }
}
