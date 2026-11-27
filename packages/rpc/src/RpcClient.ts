// The typed RPC client.
//
// Generated clients call `call()` with a dotted path and one input object. This
// class owns the single lazy session, envelope decoding, timeout/cancellation,
// reconnect and the retry policy. It knows no Cap'n Web type and no app module.

import { BackendError } from "./BackendError.js";
import { EnvelopeDecoder } from "./EnvelopeDecoder.js";
import { LazySession } from "./LazySession.js";
import { RpcConnectionError } from "./RpcConnectionError.js";
import { RpcDeadline } from "./RpcDeadline.js";
import { RpcDelay } from "./RpcDelay.js";
import { RpcProtocolError } from "./RpcProtocolError.js";
import { RpcTimeoutError } from "./RpcTimeoutError.js";
import { ReconnectPolicy } from "./ReconnectPolicy.js";
import type { RpcCallOptions, RpcSession, RpcSessionFactory } from "./types.js";

export interface RpcClientOptions {
  sessions: RpcSessionFactory;
  decoder?: EnvelopeDecoder;
  retry?: ReconnectPolicy;
  /** Default per-call timeout. Omit for no timeout. */
  timeoutMs?: number;
  delay?: RpcDelay;
}

export class RpcClient {
  readonly sessions: LazySession;
  readonly retry: ReconnectPolicy;

  readonly #decoder: EnvelopeDecoder;
  readonly #timeoutMs?: number;
  readonly #delay: RpcDelay;

  constructor(options: RpcClientOptions) {
    this.sessions = new LazySession(options.sessions);
    this.retry = options.retry ?? new ReconnectPolicy();
    this.#decoder = options.decoder ?? new EnvelopeDecoder();
    this.#timeoutMs = options.timeoutMs;
    this.#delay = options.delay ?? new RpcDelay();
  }

  get session(): RpcSession | undefined {
    return this.sessions.current;
  }

  /**
   * Call one backend path and decode its envelope.
   *
   * Transport failures retry only when `options.retry` is true. A refused
   * envelope (`BackendError`) and a malformed response never retry.
   */
  async call<T = unknown>(path: string, input?: unknown, options: RpcCallOptions = {}): Promise<T> {
    const attempts = options.retry === true ? this.retry.attempts : 1;
    const args = input === undefined ? [] : [input];
    let last: unknown;

    for (let attempt = 0; attempt < attempts; attempt++) {
      if (RpcClient.aborted(options.signal)) {
        throw options.signal?.reason ?? new RpcConnectionError(path);
      }

      const deadline = new RpcDeadline(options.signal, options.timeoutMs ?? this.#timeoutMs);

      try {
        const session = await this.sessions.open();
        const raw = await session.invoke(
          path,
          args,
          deadline.signal,
          options.idempotencyKey === undefined
            ? undefined
            : { idempotencyKey: options.idempotencyKey },
        );
        return this.#decoder.decode<T>(raw);
      } catch (error) {
        if (deadline.timedOut) throw new RpcTimeoutError(path, error);
        if (RpcClient.aborted(options.signal)) throw options.signal?.reason ?? error;
        if (error instanceof BackendError || error instanceof RpcProtocolError) throw error;

        last = error;
        this.sessions.close();

        if (attempt + 1 < attempts) await this.#delay.wait(this.retry.delay(attempt));
      } finally {
        deadline.dispose();
      }
    }

    throw new RpcConnectionError(path, last);
  }

  /** Drop the session; the next call reconnects. */
  close(): void {
    this.sessions.close();
  }

  private static aborted(signal?: AbortSignal): boolean {
    return signal?.aborted === true;
  }
}
