// The app's only reach into the backend.
//
// Core owns command invocation, concurrency and caching; this file only knows
// how to open a Cap'n Web session, run one envelope-returning call, and map a
// refused envelope onto `BackendError`.

import { newWebSocketRpcSession, type RpcStub } from "capnweb";

import { BackendError, unwrap, type Api, type Envelope } from "../../shared/types.ts";

export type EnvelopeRequest<T> = (rpc: RpcStub<Api>) => Promise<Envelope<T>>;

export class KerpaRpc {
  constructor(readonly endpoint: string = "/api") {}

  /**
   * Run one RPC call on a short-lived session.
   *
   * A refused envelope throws `BackendError`. An unreachable backend resolves
   * to `undefined` so callers can decide whether that is fatal.
   */
  async call<T>(request: EnvelopeRequest<T>): Promise<T | undefined> {
    const rpc = newWebSocketRpcSession<Api>(this.endpoint);
    if (!rpc) return undefined;

    try {
      return unwrap(await request(rpc));
    } catch (error) {
      if (error instanceof BackendError) throw error;
      return undefined;
    } finally {
      rpc[Symbol.dispose]();
    }
  }

  /** Like `call`, but an unreachable backend is an error rather than `undefined`. */
  async require<T>(request: EnvelopeRequest<T>): Promise<T> {
    const value = await this.call(request);
    if (value === undefined) throw new Error(`backend unreachable at ${this.endpoint}`);
    return value;
  }
}
