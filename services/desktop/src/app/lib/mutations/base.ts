import { RpcStub, newWebSocketRpcSession } from "capnweb";
import {
  unwrap,
  Api,
  BackendError,
  type Envelope,
} from "../../../shared/types";
import { Dataset, IStore } from "../../../shared/types.ts";
import { BaseRpc } from "../rpc";

export class BaseMutation extends BaseRpc {
  /**
   * Low-level RPC write executor. Returns null when unreachable, and throws a
   * `BackendError` when it refuses the write.
   */
  protected async write<T>(
    call: (rpc: RpcStub<Api>) => Promise<Envelope<T>>,
  ): Promise<T | null> {
    return this.callRpc(call);
  }

  /**
   * High-level orchestrator: snapshots state, applies optimistic updates locally,
   * dispatches the `write` call, and rolls back if the backend refuses.
   */
  protected async execute<T>(
    storeInstance: IStore,
    label: string,
    optimisticUpdate: (draft: Dataset) => Dataset,
    call: (rpc: RpcStub<Api>) => Promise<Envelope<T>>,
  ): Promise<boolean> {
    const sid = storeInstance.storeId;
    if (!sid) return false;

    const previousDataset = structuredClone(storeInstance.dataset);
    const draftDataset = structuredClone(previousDataset);
    const nextDataset = optimisticUpdate(draftDataset);
    storeInstance.applyDataset(nextDataset);

    try {
      const result = await this.write(call);
      if (result === null) return true;

      await storeInstance.hydrate(true);
      return true;
    } catch (error) {
      storeInstance.applyDataset(previousDataset);
      storeInstance.toast(
        error instanceof BackendError
          ? error.problem.detail
          : `Could not ${label}.`,
      );
      return false;
    }
  }
}
