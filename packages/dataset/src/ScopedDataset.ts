// One document per scope, hydrated once and replaced on demand.
//
// A screen that must stay usable while the backend is unreachable cannot wait
// for a fetch before it renders. `ScopedDataset` hands out an empty document
// for every scope immediately, then replaces it with the backend snapshot when
// one arrives. Reads are synchronous and identity-stable between writes.

export interface ScopedDatasetOptions<T> {
  /** The scope the UI is currently looking at, read on every access. */
  scope: () => string;
  /** The empty document for a scope, used until the backend answers. */
  empty: (scope: string) => T;
  /**
   * The property that carries the scope id on a document.
   * Defaults to `"storeId"`.
   */
  key?: keyof T & string;
  /**
   * Fetch one scope. Resolve `null` when the backend is unreachable so the
   * optimistic document stays in place.
   */
  load?: (scope: string, signal: AbortSignal) => Promise<T | null>;
}

export class ScopedDataset<T> extends EventTarget {
  readonly #scope: () => string;
  readonly #empty: (scope: string) => T;
  readonly #key: keyof T & string;
  readonly #load?: (scope: string, signal: AbortSignal) => Promise<T | null>;

  readonly #documents = new Map<string, T>();
  readonly #loaded = new Set<string>();
  readonly #inflight = new Map<string, AbortController>();

  constructor(options: ScopedDatasetOptions<T>) {
    super();
    this.#scope = options.scope;
    this.#empty = options.empty;
    this.#key = options.key ?? ("storeId" as keyof T & string);
    this.#load = options.load;
  }

  /** The scope the UI is currently looking at. */
  get scopeId(): string {
    return this.#scope();
  }

  /** True once this scope has been hydrated at least once. */
  get loaded(): boolean {
    return this.#loaded.has(this.scopeId);
  }

  /**
   * The current document.
   *
   * The empty document is created lazily and cached, so repeated reads in one
   * render return the same array identities and keyed list patching stays
   * cheap.
   */
  get dataset(): T {
    return this.document(this.scopeId);
  }

  /** The document for one scope, creating the empty one on first read. */
  document(scope: string): T {
    let document = this.#documents.get(scope);
    if (document === undefined) {
      document = this.#empty(scope);
      this.#documents.set(scope, document);
    }
    return document;
  }

  /** Replace a scope's document, for example after a write or a test fixture. */
  apply(document: T): void {
    const scope = this.scopeOf(document);
    this.#documents.set(scope, document);
    this.#loaded.add(scope);
    this.emit();
  }

  /**
   * Fetch the current scope's document.
   *
   * Safe to call repeatedly: a scope is fetched at most once unless `force` is
   * set. A concurrent call joins the in-flight request instead of opening a
   * second one. Returns false when the backend is unreachable or the scope is
   * empty, leaving the optimistic document in place.
   */
  async hydrate(force = false): Promise<boolean> {
    const scope = this.scopeId;
    if (scope === "" || this.#load === undefined) return false;

    const inflight = this.#inflight.get(scope);
    if (inflight !== undefined) {
      if (!force) return this.#loaded.has(scope);
      inflight.abort();
    }

    if (!force && this.#loaded.has(scope)) return true;

    const controller = new AbortController();
    this.#inflight.set(scope, controller);

    try {
      const document = await this.#load(scope, controller.signal);
      if (document === null) return false;
      if (controller.signal.aborted) return false;
      this.apply(document);
      return true;
    } catch (error) {
      if (controller.signal.aborted) return false;
      throw error;
    } finally {
      if (this.#inflight.get(scope) === controller) this.#inflight.delete(scope);
    }
  }

  /** Notify every subscriber that the current document changed. */
  emit(): void {
    this.dispatchEvent(new Event("change"));
  }

  /** Report a problem through the same channel the shell uses for toasts. */
  toast(message: string): void {
    this.dispatchEvent(new CustomEvent<string>("toast", { detail: message }));
  }

  /** Subscribe to change events; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void {
    this.addEventListener("change", listener);
    return () => this.removeEventListener("change", listener);
  }

  /** Drop every cached document and cancel any in-flight fetch. */
  clear(): void {
    for (const controller of this.#inflight.values()) controller.abort();
    this.#inflight.clear();
    this.#documents.clear();
    this.#loaded.clear();
    this.emit();
  }

  private scopeOf(document: T): string {
    const value = (document as Record<string, unknown>)[this.#key];
    if (typeof value === "string" && value !== "") return value;
    return this.scopeId;
  }
}
