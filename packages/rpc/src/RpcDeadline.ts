// One call's abort signal.
//
// It combines the caller's signal with an optional timeout, and remembers why
// it aborted so the client can distinguish cancellation from a deadline.

export class RpcDeadline {
  readonly signal: AbortSignal;

  readonly #controller = new AbortController();
  readonly #caller?: AbortSignal;
  #timer?: ReturnType<typeof setTimeout>;
  #timedOut = false;

  constructor(caller?: AbortSignal, timeoutMs?: number) {
    this.#caller = caller;
    this.signal = this.#controller.signal;

    if (caller?.aborted === true) {
      this.#controller.abort(caller.reason);
    } else {
      caller?.addEventListener("abort", this.#cancel, { once: true });
    }

    if (timeoutMs !== undefined && timeoutMs > 0) {
      this.#timer = setTimeout(() => {
        this.#timedOut = true;
        this.#controller.abort(new Error("RPC deadline exceeded"));
      }, timeoutMs);
    }
  }

  get timedOut(): boolean {
    return this.#timedOut;
  }

  get aborted(): boolean {
    return this.signal.aborted;
  }

  dispose(): void {
    if (this.#timer !== undefined) clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#caller?.removeEventListener("abort", this.#cancel);
  }

  readonly #cancel = (): void => {
    this.#controller.abort(this.#caller?.reason);
  };
}
