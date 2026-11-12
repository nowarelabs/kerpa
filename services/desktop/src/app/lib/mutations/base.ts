import type { RpcStub } from "capnweb";
import {
  BackendError,
  type ActionClass,
  type Api,
  type Dataset,
  type Envelope,
  type IStore,
} from "../../../shared/types.ts";
import { BaseRpc } from "../rpc/index.ts";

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
    // Concrete mutations read `store.storeId` synchronously, so make sure the
    // session has been loaded before snapshotting or applying anything.
    if (!(await storeInstance.authenticate())) return false;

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

  /**
   * Action-based variant of `execute`. The action is constructed only after
   * authentication has resolved, so `BaseAction.storeId` never captures the
   * empty id of a session that has not loaded yet.
   */
  protected async executeAction<TParams, TResult>(
    storeInstance: IStore,
    label: string,
    Action: ActionClass<TParams, TResult>,
    params: TParams,
    optimisticUpdate: (draft: Dataset) => Dataset,
  ): Promise<boolean> {
    return this.execute(storeInstance, label, optimisticUpdate, (rpc) =>
      new Action(storeInstance.storeId, params).dispatch(rpc),
    );
  }
}
