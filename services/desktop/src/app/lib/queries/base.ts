import { RpcStub } from "capnweb";
import { Api, type Envelope } from "../../../shared/types";
import { BaseRpc } from "../rpc";

export class BaseQuery extends BaseRpc {
  /**
   * Low-level RPC read executor. Returns null when unreachable, and throws a
   * `BackendError` when it refuses the read.
   */
  protected async read<T>(
    call: (rpc: RpcStub<Api>) => Promise<Envelope<T>>,
  ): Promise<T | null> {
    return this.callRpc(call);
  }

  /**
   * Low-level RPC write executor. Returns null when unreachable, and throws a
   * `BackendError` when it refuses the write.
   */
  protected async write<T>(
    call: (rpc: RpcStub<Api>) => Promise<Envelope<T>>,
  ): Promise<T | null> {
    return this.callRpc(call);
  }
}
