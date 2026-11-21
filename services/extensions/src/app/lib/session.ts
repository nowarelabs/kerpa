// App-wide session service.
//
// This replaces the old mutable `BaseStore`. State now lives in core
// capability handles instead of a hand-rolled `EventTarget`: elements read
// through `BaseReader`, writers go through `BaseWriter`, and a failed read is
// reported by the owning `BaseQuery`'s `status`/`error` rather than a toast
// event on a global bus.

import { BaseReader, BaseWriter } from "@kerpa/core";

import type { Auth, Dataset, Session } from "../../shared/types.ts";
import { KerpaRpc } from "./api.ts";
import { AuthQuery, DatasetQuery } from "./queries/index.ts";

/** True when `session` grants `action` (or the wildcard `"*"`). */
export function allows(session: Session | null, action: string): boolean {
  const permissions = session?.permissions;
  if (!permissions?.length) return false;
  return permissions.includes("*") || permissions.includes(action);
}

export class KerpaSession {
  /** The RPC reach shared by every query and command. */
  readonly rpc: KerpaRpc;

  /** Cache for the backend auth state. */
  readonly auth: AuthQuery;

  readonly #authReader: BaseReader<Auth>;
  readonly #datasets = new Map<string, DatasetQuery>();

  constructor(rpc: KerpaRpc = new KerpaRpc()) {
    this.rpc = rpc;
    this.auth = new AuthQuery(rpc);
    this.#authReader = new BaseReader<Auth>(this.auth);
  }

  /** Read-only view of the backend auth state; subscribe to react to sign-in. */
  get authReader(): BaseReader<Auth> {
    return this.#authReader;
  }

  /** Current session, or null while signed out or before auth has loaded. */
  get session(): Session | null {
    return this.auth.data?.session ?? null;
  }

  /** Id of the store for the current session, or "" when there is none. */
  get storeId(): string {
    return this.session?.storeId ?? "";
  }

  get signedIn(): boolean {
    return this.session !== null;
  }

  /** True when the session grants `action`; signed-out sessions never can. */
  can(action: string): boolean {
    return allows(this.session, action);
  }

  /** Load and cache the backend auth state. */
  authenticate(): Promise<Auth> {
    return this.auth.ensure();
  }

  /** Cached read model for one store, created on first use. */
  dataset(storeId: string): DatasetQuery {
    let query = this.#datasets.get(storeId);
    if (!query) {
      query = new DatasetQuery(this.rpc, storeId);
      this.#datasets.set(storeId, query);
    }
    return query;
  }

  /** Read capability for a store's data. */
  datasetReader(storeId: string): BaseReader<Dataset> {
    return new BaseReader<Dataset>(this.dataset(storeId));
  }

  /** Write capability for a store's data, for optimistic command updates. */
  datasetWriter(storeId: string): BaseWriter<Dataset> {
    return new BaseWriter<Dataset>(this.dataset(storeId));
  }
}
