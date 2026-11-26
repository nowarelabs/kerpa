/** No session could deliver the call after the configured attempts. */
export class RpcConnectionError extends Error {
  readonly path: string;

  constructor(path: string, cause?: unknown) {
    super(`RPC call ${path} could not reach the backend.`, { cause });
    this.name = "RpcConnectionError";
    this.path = path;
  }
}
