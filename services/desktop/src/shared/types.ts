import type { RpcStub, RpcTarget } from "capnweb";

/**
 * Root of the service's Cap'n Web API.
 *
 * This interface is the single source of truth for both sides of the RPC
 * boundary:
 *
 * - The workerd server implements it in `src/server/api.ts` with `ApiImpl`.
 * - The browser client consumes it as a typed stub with
 *   `newWebSocketRpcSession<Api>("/api")`.
 *
 * Add methods and supporting types here first, then implement them on the
 * server; the client receives the new signatures automatically.
 *
 * @example
 * ```ts
 * const api = newWebSocketRpcSession<Api>("/api");
 * console.log(unwrap(await api.ping())); // "pong"
 * ```
 */
export interface Api extends RpcTarget {
  /**
   * Liveness probe for the RPC session.
   *
   * @returns The literal string `"pong"`.
   */
  ping(): Envelope<string>;

  /**
   * Echoes a message back to the caller.
   *
   * Useful for verifying that arguments and return values survive
   * serialization across the RPC boundary.
   *
   * @param message - Text to send through the RPC session.
   * @returns The same text that was passed in.
   */
  echo(message: string): Envelope<string>;

  /**
   * Returns static metadata about the running service.
   *
   * @returns The service's identity and process start time.
   */
  getServiceInfo(): Envelope<ServiceInfo>;

  /**
   * Returns the authentication state for the current connection.
   *
   * The client store reads `session.storeId` from this to decide which
   * read model to load.
   */
  auth(): Envelope<Auth>;

  /**
   * Returns the read model for a store.
   *
   * @param storeId - Id of the store whose dataset should be loaded.
   */
  loadDataset(storeId: string): Envelope<Dataset>;
}

/**
 * Static metadata describing a running Kerpa service.
 */
export interface ServiceInfo {
  /** Service name, matching its directory under `services/`. */
  name: string;

  /** Version declared in the service's `package.json`. */
  version: string;

  /** Epoch milliseconds at which the worker was initialized. */
  startedAt: number;
}

/**
 * Payload served from `/config.json` and read by the browser shell.
 */
export interface Config {
  /** Base URL of the backend service the shell should call. */
  backendUrl: string;
}

/**
 * Bindings provided to the workerd server.
 *
 * Each property corresponds to a `bindings` entry in `workerd.capnp`.
 */
export interface Env {
  /** Base URL of the backend service. */
  BACKEND_URL: string;
}

export interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  detail: string;
  code: string;
}

export class BackendError extends Error {
  readonly problem: ProblemDetails;

  constructor(problem: ProblemDetails) {
    super(problem.detail);
    this.name = "BackendError";
    this.problem = problem;
  }
}

export type Envelope<T> =
  | { ok: true; value: T }
  | { ok: false; problem: ProblemDetails };

export function unwrap<T>(envelope: Envelope<T>): T {
  if (!envelope.ok) throw new BackendError(envelope.problem);
  return envelope.value;
}

/**
 * Constructor signature for a concrete action.
 *
 * Mutations use this to construct an action only after the store has
 * authenticated, so the action captures the current `storeId`.
 */
export type ActionClass<TParams = void, TResult = void> = new (
  storeId: string,
  params: TParams,
) => {
  readonly actionId: string;
  readonly timestamp: number;
  readonly storeId: string;
  readonly params: TParams;
  dispatch(rpc: RpcStub<Api>): Promise<Envelope<TResult>>;
};

export interface Dataset {
  storeId: string;
}

/**
 * A signed-in session, as reported by the backend API.
 */
export interface Session {
  /** Store the session is currently operating on. */
  storeId: string;

  /**
   * Permission actions granted to the session, checked by `IStore.can()`.
   * Use `"*"` to grant every action.
   */
  permissions?: string[];
}

/**
 * Authentication state for the current connection.
 */
export interface Auth {
  /** Current session, or null when signed out. */
  session: Session | null;
}

/**
 * Public contract of the client-side store: a per-store read model cache
 * that hydrates from the backend and notifies listeners through DOM events.
 *
 * Events dispatched:
 *  - "change": CustomEvent-less Event, fired whenever the read model changes.
 *  - "toast":  CustomEvent<string>, `detail` holds the message to display.
 */
export interface IStore extends EventTarget {
  /** Id of the store for the current session, or "" when there is no session. */
  readonly storeId: string;

  /** Current session, or null when signed out or auth has not loaded yet. */
  readonly session: Session | null;

  /** True once a session has been loaded. */
  readonly signedIn: boolean;

  /**
   * Read model for the current store. Returns an empty dataset
   * if none has been loaded yet.
   */
  readonly dataset: Dataset;

  /**
   * True when the session grants `action` (or the wildcard `"*"`).
   * Returns false while signed out.
   */
  can(action: string): boolean;

  /** Replace a store's read model, mark it hydrated, and emit "change". */
  applyDataset(dataset: Dataset): void;

  /**
   * Read authentication state from the backend API and cache it.
   * Clears cached per-store data when the session's store changes.
   * @returns true when auth was loaded, false when the backend was unreachable.
   */
  authenticate(force?: boolean): Promise<boolean>;

  /**
   * Load the current store's dataset from the backend.
   * Skips the request when already hydrated or in flight, unless `force` is true.
   * @returns true if the store is hydrated after the call, false otherwise.
   */
  hydrate(force?: boolean): Promise<boolean>;

  /** Dispatch a "change" event to notify subscribers. */
  emit(): void;

  /** Dispatch a "toast" event carrying `message` as its detail. */
  toast(message: string): void;

  /** Generate a unique, prefixed client-side id. */
  nextId(prefix: string): string;

  /** Clear all per-store state (datasets, hydration flags) and emit "change". */
  reset(): void;
}
