// The transport seam for generated table services.
//
// Generated services extend Kerpa's transport-neutral `TableService`: they hold
// the database, validate input and never reject. Cap'n Web still needs an
// `RpcTarget` stub to hand a caller, so `ServiceTarget` is the thin adapter that
// carries one service across the wire. Keeping the two apart means generated
// code stays usable from HTTP or in-process callers too.

import { RpcTarget } from "capnweb";

import type { Result, TableService } from "@kerpa/backend";

/** Wraps one table service so it can be returned over Cap'n Web. */
export class ServiceTarget extends RpcTarget {
  readonly #service: TableService;

  constructor(service: TableService) {
    super();
    this.#service = service;
  }

  /** Never rejects. */
  call<T = unknown>(input: unknown): Promise<Result<T>> {
    return this.#service.call<T>(input);
  }
}
