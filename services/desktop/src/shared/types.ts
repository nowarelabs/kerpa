import type { RpcTarget } from "capnweb";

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

export type Envelope<T> = { ok: true; value: T } | { ok: false; problem: ProblemDetails };

export function unwrap<T>(envelope: Envelope<T>): T {
  if (!envelope.ok) throw new BackendError(envelope.problem);
  return envelope.value;
}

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
   * Permission actions granted to the session, checked by `KerpaSession.can()`.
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
