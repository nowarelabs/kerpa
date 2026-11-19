// State and capability handles.
//
// Queries are read-only async sources. Selectors are pure projections over one
// or more readable sources. Readers, loaders, writers and transports expose
// least-privilege slices of that world to the layers below:
//
//   Reader<T>    read + subscribe            Elements, Sections
//   Loader<T>    warm the cache              Layouts, Router
//   Writer<T>    write the cache             Command internals
//   Transport<C> invoke Commands             Pages

/** Anything a reader or selector can observe. */
export interface Readable<T> {
  readonly data: T | undefined;
  subscribe(listener: () => void): () => void;
}

/** Anything a writer can update. */
export interface Writable<T> {
  readonly data: T | undefined;
  setData(value: T): void;
}

export type QueryStatus = "idle" | "loading" | "success" | "error";

export interface QueryOptions<T> {
  /** Stable cache identity. Defaults to the subclass name. */
  key?: string;
  /** Milliseconds a successful value stays fresh. Defaults to `0`. */
  staleTime?: number;
  /** Value present before the first fetch. */
  initialData?: T;
}

export interface EnsureOptions {
  /** Ignore `staleTime` and an existing value. */
  force?: boolean;
  /** Cancel the fetch when this signal aborts. */
  signal?: AbortSignal;
}

/** Read-only async data with deduplication and freshness. */
export abstract class BaseQuery<T> implements Readable<T>, Writable<T> {
  readonly key: string;
  readonly staleTime: number;

  #data: T | undefined;
  #error: unknown;
  #status: QueryStatus = "idle";
  #updatedAt = 0;
  #inflight?: Promise<T>;
  #listeners = new Set<() => void>();

  constructor(options: QueryOptions<T> = {}) {
    this.key = options.key ?? this.constructor.name;
    this.staleTime = options.staleTime ?? 0;

    if (options.initialData !== undefined) {
      this.#data = options.initialData;
      this.#status = "success";
      this.#updatedAt = Date.now();
    }
  }

  /** The last successful value. */
  get data(): T | undefined {
    return this.#data;
  }

  get status(): QueryStatus {
    return this.#status;
  }

  get error(): unknown {
    return this.#error;
  }

  /** True when there is a value and it is still inside `staleTime`. */
  get fresh(): boolean {
    return this.#status === "success" && Date.now() - this.#updatedAt < this.staleTime;
  }

  /** Fetch the value, joining an in-flight request unless `force` is set. */
  ensure(options: EnsureOptions = {}): Promise<T> {
    if (this.#inflight && !options.force) return this.#inflight;

    if (!options.force && this.fresh) return Promise.resolve(this.#data as T);

    const controller = new AbortController();
    const abort = () => controller.abort();
    options.signal?.addEventListener("abort", abort, { once: true });

    this.#status = "loading";
    this.#error = undefined;
    this.#notify();

    const request = this.fetch(controller.signal)
      .then((value) => {
        this.#data = value;
        this.#status = "success";
        this.#updatedAt = Date.now();
        this.#error = undefined;
        this.#notify();
        return value;
      })
      .catch((error: unknown) => {
        if (isAbort(error)) {
          this.#status = this.#data === undefined ? "idle" : "success";
        } else {
          this.#status = "error";
          this.#error = error;
        }
        this.#notify();
        throw error;
      })
      .finally(() => {
        options.signal?.removeEventListener("abort", abort);
        if (this.#inflight === request) this.#inflight = undefined;
      });

    this.#inflight = request;
    return request;
  }

  /** Force a refetch, even when the current value is fresh. */
  refresh(options: Omit<EnsureOptions, "force"> = {}): Promise<T> {
    return this.ensure({ ...options, force: true });
  }

  /** Replace the cache value (writer or optimistic command). */
  setData(value: T): void {
    this.#data = value;
    this.#status = "success";
    this.#updatedAt = Date.now();
    this.#error = undefined;
    this.#notify();
  }

  /** Mark the value stale; the next `ensure()` refetches. */
  invalidate(): void {
    this.#updatedAt = 0;
    this.#notify();
  }

  /** Drop the cached value and status. */
  reset(): void {
    this.#data = undefined;
    this.#status = "idle";
    this.#updatedAt = 0;
    this.#error = undefined;
    this.#notify();
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #notify(): void {
    for (const listener of Array.from(this.#listeners)) listener();
  }

  /** Perform one network/local read. */
  protected abstract fetch(signal: AbortSignal): Promise<T>;
}

/** Pure projection over one or more readable sources. */
export abstract class BaseSelector<TIn, TOut> implements Readable<TOut> {
  readonly #sources: Readable<TIn>[];
  #listeners = new Set<() => void>();
  #unsubscribers: Array<() => void> = [];
  #inputs: TIn[] | undefined;
  #value: TOut | undefined;
  #hasValue = false;

  constructor(...sources: Readable<TIn>[]) {
    this.#sources = sources;
  }

  get data(): TOut | undefined {
    return this.#compute(false);
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    if (this.#listeners.size === 1) this.#connect();
    this.#compute(true);
    return () => {
      this.#listeners.delete(listener);
      if (this.#listeners.size === 0) this.#disconnect();
    };
  }

  /** The projection. Subclasses implement this as a pure function. */
  protected abstract select(...inputs: TIn[]): TOut;

  #compute(notify: boolean): TOut | undefined {
    const inputs = this.#sources.map((source) => source.data);
    if (inputs.some((value) => value === undefined)) {
      this.#inputs = undefined;
      this.#value = undefined;
      this.#hasValue = false;
      if (notify) this.#notify();
      return undefined;
    }

    const typed = inputs as TIn[];
    if (this.#hasValue && sameInputs(this.#inputs, typed)) return this.#value;

    this.#inputs = typed;
    this.#value = this.select(...typed);
    this.#hasValue = true;
    if (notify) this.#notify();
    return this.#value;
  }

  #connect(): void {
    for (const source of this.#sources) {
      this.#unsubscribers.push(source.subscribe(() => this.#compute(true)));
    }
  }

  #disconnect(): void {
    for (const unsubscribe of this.#unsubscribers.splice(0)) unsubscribe();
  }

  #notify(): void {
    for (const listener of Array.from(this.#listeners)) listener();
  }
}

/** Read-only capability handle handed down the tree. */
export class BaseReader<T> implements Readable<T> {
  readonly #source: Readable<T>;

  constructor(source: Readable<T>) {
    this.#source = source;
  }

  get data(): T | undefined {
    return this.#source.data;
  }

  /** The value, or a loud error when the source has not produced one. */
  get value(): T {
    const data = this.#source.data;
    if (data === undefined) throw new Error("reader has no data yet");
    return data;
  }

  subscribe(listener: () => void): () => void {
    return this.#source.subscribe(listener);
  }
}

/** Cache-warming handle: status only, no value reads. */
export class BaseLoader<T> {
  readonly #query: BaseQuery<T>;

  constructor(query: BaseQuery<T>) {
    this.#query = query;
  }

  get status(): QueryStatus {
    return this.#query.status;
  }

  get loading(): boolean {
    return this.#query.status === "loading";
  }

  load(): Promise<T> {
    return this.#query.ensure();
  }
}

/** Synchronous cache-writing handle. */
export class BaseWriter<T> {
  readonly #target: Writable<T>;

  constructor(target: Writable<T>) {
    this.#target = target;
  }

  get data(): T | undefined {
    return this.#target.data;
  }

  write(value: T): void {
    this.#target.setData(value);
  }

  update(project: (current: T | undefined) => T): void {
    this.write(project(this.#target.data));
  }
}

export type Concurrency = "parallel" | "queue" | "replace" | "drop";

export interface CommandContext<C = unknown> {
  readonly transport: BaseTransport<C>;
  readonly signal: AbortSignal;
}

/** A mutation with an optimistic hook and a typed result. */
export abstract class BaseCommand<TPayload = void, TResult = void, C = unknown> {
  /** How the transport treats concurrent invocations of this command. */
  static concurrency: Concurrency = "parallel";

  abstract execute(payload: TPayload, context: CommandContext<C>): Promise<TResult>;

  /** Apply an optimistic cache update before `execute()` runs. */
  optimistic?(payload: TPayload): void;

  /** Invalidate queries after success (optional). */
  invalidate?(): void;

  /** Transport entry point. Prefer `page.do()` or `transport.do()`. */
  async run(payload: TPayload, transport: BaseTransport<C>, signal: AbortSignal): Promise<TResult> {
    this.optimistic?.(payload);
    const result = await this.execute(payload, { transport, signal });
    this.invalidate?.();
    return result;
  }
}

export type CommandClass<TPayload, TResult, C = unknown> = new () => BaseCommand<
  TPayload,
  TResult,
  C
>;

export type CommandInput<TPayload, TResult, C = unknown> =
  | BaseCommand<TPayload, TResult, C>
  | CommandClass<TPayload, TResult, C>;

/** The page's network-mutation capability. */
export class BaseTransport<C = unknown> {
  readonly context: C | undefined;

  #pending = new Map<Function, Promise<unknown>>();
  #controllers = new Map<Function, AbortController>();

  constructor(context?: C) {
    this.context = context;
  }

  /** Invoke a command, applying its declared concurrency policy. */
  do<TPayload, TResult>(
    command: CommandInput<TPayload, TResult, C>,
    payload: TPayload,
  ): Promise<TResult> {
    const instance = typeof command === "function" ? new command() : command;
    const ctor = (
      typeof command === "function" ? command : command.constructor
    ) as typeof BaseCommand;
    const policy = ctor.concurrency ?? "parallel";

    if (policy === "drop") {
      const pending = this.#pending.get(ctor);
      if (pending) return pending as Promise<TResult>;
    }

    if (policy === "replace") {
      this.#controllers.get(ctor)?.abort();
    }

    const start = (): Promise<TResult> => {
      const controller = new AbortController();
      this.#controllers.set(ctor, controller);

      const promise = instance.run(payload, this, controller.signal).finally(() => {
        if (this.#controllers.get(ctor) === controller) this.#controllers.delete(ctor);
      });

      if (policy !== "parallel") {
        this.#pending.set(ctor, promise);
        promise.then(
          () => {
            if (this.#pending.get(ctor) === promise) this.#pending.delete(ctor);
          },
          () => {
            if (this.#pending.get(ctor) === promise) this.#pending.delete(ctor);
          },
        );
      }

      return promise;
    };

    if (policy === "queue") {
      const previous = this.#pending.get(ctor) ?? Promise.resolve();
      const promise = previous.catch(() => undefined).then(start);

      this.#pending.set(ctor, promise);
      promise.then(
        () => {
          if (this.#pending.get(ctor) === promise) this.#pending.delete(ctor);
        },
        () => {
          if (this.#pending.get(ctor) === promise) this.#pending.delete(ctor);
        },
      );

      return promise;
    }

    return start();
  }
}

/** A stateless, one-shot handler. */
export abstract class BaseAction<TPayload = void, TResult = void> {
  readonly payload: TPayload;

  constructor(payload: TPayload) {
    this.payload = payload;
  }

  abstract execute(): TResult | Promise<TResult>;

  run(): Promise<TResult> {
    return Promise.resolve(this.execute());
  }
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SettingOptions<T> {
  key: string;
  defaultValue: T;
  /** Storage backend. Defaults to `localStorage`, then process memory. */
  storage?: StorageLike;
  parse?: (raw: string) => T;
  serialize?: (value: T) => string;
  validate?: (value: unknown) => boolean;
}

const memory = new Map<string, string>();

const memoryStorage: StorageLike = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => void memory.set(key, value),
  removeItem: (key) => void memory.delete(key),
};

/** Schema-validated local preference. */
export class BaseSetting<T> {
  readonly key: string;

  #options: SettingOptions<T>;
  #storage: StorageLike;
  #value: T;
  #listeners = new Set<(value: T) => void>();

  constructor(options: SettingOptions<T>) {
    this.#options = options;
    this.key = options.key;
    this.#storage = options.storage ?? defaultStorage();
    this.#value = this.#load();
  }

  get value(): T {
    return this.#value;
  }

  set value(next: T) {
    if (this.#options.validate && !this.#options.validate(next)) {
      throw new Error(`setting "${this.key}" rejected value`);
    }

    this.#value = next;
    this.#storage.setItem(this.key, this.#serialize(next));
    for (const listener of Array.from(this.#listeners)) listener(next);
  }

  reset(): void {
    this.#storage.removeItem(this.key);
    this.#value = this.#options.defaultValue;
    for (const listener of Array.from(this.#listeners)) listener(this.#value);
  }

  subscribe(listener: (value: T) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #load(): T {
    const raw = this.#storage.getItem(this.key);
    if (raw === null) return this.#options.defaultValue;

    try {
      const value = this.#options.parse ? this.#options.parse(raw) : (JSON.parse(raw) as T);
      if (this.#options.validate && !this.#options.validate(value)) {
        return this.#options.defaultValue;
      }
      return value;
    } catch {
      return this.#options.defaultValue;
    }
  }

  #serialize(value: T): string {
    return this.#options.serialize ? this.#options.serialize(value) : JSON.stringify(value);
  }
}

function defaultStorage(): StorageLike {
  try {
    const local = (globalThis as { localStorage?: StorageLike }).localStorage;
    if (local) return local;
  } catch {
    // Access to localStorage can throw in sandboxed frames.
  }
  return memoryStorage;
}

function sameInputs<T>(previous: readonly T[] | undefined, next: readonly T[]): boolean {
  if (!previous || previous.length !== next.length) return false;
  return previous.every((value, index) => Object.is(value, next[index]));
}

function isAbort(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: string }).name === "AbortError"
  );
}
