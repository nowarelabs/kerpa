import type { Auth } from "../../../shared/types.ts";
import { BaseQuery } from "./base.ts";

/** Reads the session that authorizes the current connection. */
export class AuthQuery extends BaseQuery {
  /**
   * @returns The backend's auth state, or null when it is unreachable.
   */
  load(): Promise<Auth | null> {
    return this.read((rpc) => rpc.auth());
  }
}
