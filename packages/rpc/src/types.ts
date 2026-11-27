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
  /**
   * Invoke one dotted path, for example `"products.create"`.
   *
   * `meta` carries call-scoped facts the session may need on the wire, such as
   * an idempotency key supplied by `@kerpa/queue`.
   */
  invoke(
    path: string,
    args: readonly unknown[],
    signal: AbortSignal,
    meta?: RpcCallMeta,
  ): Promise<unknown>;
  close(): void;
  readonly closed: boolean;
}

/** Transport-level facts about one call. */
export interface RpcCallMeta {
  /** Stable key for a write that may be delivered more than once. */
  readonly idempotencyKey?: string;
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
  /** Forward a queue idempotency key to the session adapter. */
  idempotencyKey?: string;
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
