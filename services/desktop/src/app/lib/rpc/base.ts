import { RpcStub, newWebSocketRpcSession } from "capnweb";
import {
  unwrap,
  Api,
  BackendError,
  type Envelope,
} from "../../../shared/types";

export class BaseRpc {
  constructor(protected readonly endpoint: string = "/api") {}

  /**
   * Execute one RPC call on a short-lived session. Returns null when the
   * backend is unreachable, and rethrows a `BackendError` when it refuses.
   */
  protected async callRpc<T>(
    call: (rpc: RpcStub<Api>) => Promise<Envelope<T>>,
  ): Promise<T | null> {
    const rpc = newWebSocketRpcSession<Api>(this.endpoint);
    if (!rpc) return null;

    try {
      return unwrap(await call(rpc));
    } catch (error) {
      if (error instanceof BackendError) throw error;
      return null;
    } finally {
      rpc[Symbol.dispose]();
    }
  }
}
