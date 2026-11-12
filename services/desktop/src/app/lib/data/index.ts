import { Dataset, IStore } from "../../../shared/types.ts";

/** An read model; replaced by the backend's dataset after sign-in. */
export function emptyDataset(storeId = ""): Dataset {
  return {
    storeId,
  };
}
