// @kerpa/rpc
//
// A network-backed transport around one lazy session. Envelopes decode into
// values or `BackendError`; transport failures can retry, time out or cancel;
// and generated clients add the typed methods over `RpcClient.call`.
//
// Every behaviour is a class, one per file. An envelope, problem and session
// adapter are interfaces, because a socket is supplied by the application.

export { BackendError } from "./BackendError.js";
export { EnvelopeDecoder } from "./EnvelopeDecoder.js";
export { LazySession } from "./LazySession.js";
export { ReconnectPolicy } from "./ReconnectPolicy.js";
export { RpcClient, type RpcClientOptions } from "./RpcClient.js";
export { RpcConnectionError } from "./RpcConnectionError.js";
export { RpcDeadline } from "./RpcDeadline.js";
export { RpcDelay } from "./RpcDelay.js";
export { RpcProtocolError } from "./RpcProtocolError.js";
export { RpcTimeoutError } from "./RpcTimeoutError.js";
export { RpcTransport, type RpcContext } from "./RpcTransport.js";
export type {
  ReconnectOptions,
  RpcCallOptions,
  RpcEnvelope,
  RpcCallMeta,
  RpcProblem,
  RpcSession,
  RpcSessionFactory,
} from "./types.js";
