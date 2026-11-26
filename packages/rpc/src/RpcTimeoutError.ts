/** One call exceeded its deadline. */
export class RpcTimeoutError extends Error {
  readonly path: string;

  constructor(path: string, cause?: unknown) {
    super(`RPC call ${path} timed out.`, { cause });
    this.name = "RpcTimeoutError";
    this.path = path;
  }
}
