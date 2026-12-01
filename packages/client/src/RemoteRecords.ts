// The table surface every Kerpa backend exposes.
//
// `service(table, operation).call(input)` is the convention generated services
// share: one path, one input object, one row or page back. The client keeps the
// five operations here so a page never rebuilds the envelope by hand.

/** The one method a table client needs. `RpcClient` satisfies it. */
export interface ClientInvoker {
  call<T = unknown>(
    path: string,
    input?: unknown,
    options?: {
      signal?: AbortSignal;
      retry?: boolean;
      timeoutMs?: number;
      idempotencyKey?: string;
    },
  ): Promise<T>;
}

interface Page<T> {
  rows: T[];
}

export class RemoteRecords {
  readonly #invoker: ClientInvoker;
  readonly #prefix: string;

  constructor(invoker: ClientInvoker, prefix = "service") {
    this.#invoker = invoker;
    this.#prefix = prefix;
  }

  async query<T>(table: string, input: unknown = {}): Promise<T[] | null> {
    const page = await this.#invoker.call<Page<T>>(`${this.#prefix}.call`, {
      table,
      operation: "query",
      input,
    });
    return page?.rows ?? null;
  }

  create<T>(table: string, input: unknown): Promise<T | null> {
    return this.#invoker.call<T | null>(`${this.#prefix}.call`, {
      table,
      operation: "create",
      input,
    });
  }

  update<T>(table: string, id: string, patch: unknown): Promise<T | null> {
    return this.#invoker.call<T | null>(`${this.#prefix}.call`, {
      table,
      operation: "update",
      input: { id, patch },
    });
  }

  upsert<T>(table: string, input: unknown): Promise<T | null> {
    return this.#invoker.call<T | null>(`${this.#prefix}.call`, {
      table,
      operation: "upsert",
      input,
    });
  }

  async delete(table: string, id: string): Promise<boolean> {
    const result = await this.#invoker.call<{ deleted: boolean }>(`${this.#prefix}.call`, {
      table,
      operation: "delete",
      input: { id },
    });
    return result?.deleted ?? false;
  }
}
