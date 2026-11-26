// Plain data for the RPC boundary.
//
// An envelope is the backend's `Result` after it crossed the wire. A session is
// a transport adapter, not a socket: it answers one path call and reports
// whether it is still usable. Applications implement it for Cap'n Web, HTTP or
// an in-process double.

export interface RpcProblem {
  readonly type?: string;
  readonly title?: string;
  readonly status?: number;
  readonly detail: string;
  readonly code: string;
}

export type RpcEnvelope<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly problem: RpcProblem };

export interface RpcSession {
  /** Invoke one dotted path, for example `"products.create"`. */
  invoke(path: string, args: readonly unknown[], signal: AbortSignal): Promise<unknown>;
  close(): void;
  readonly closed: boolean;
}

/** Opens a fresh session after a disconnect or a failed call. */
export interface RpcSessionFactory {
  open(): Promise<RpcSession>;
}

export interface RpcCallOptions {
  /** Cancel this call only. */
  signal?: AbortSignal;
  /** Per-call timeout; overrides the client default. */
  timeoutMs?: number;
  /** Retry transport failures. Off by default; enable for reads. */
  retry?: boolean;
}

export interface ReconnectOptions {
  /** Total tries, including the first. Defaults to `3`. */
  attempts?: number;
  /** First retry delay in milliseconds. Defaults to `250`. */
  baseDelay?: number;
  /** Maximum retry delay in milliseconds. Defaults to `5000`. */
  maxDelay?: number;
  /** Fraction of the delay added or removed at random. Defaults to `0.2`. */
  jitter?: number;
  /** Test seam for randomness. */
  random?: () => number;
}
