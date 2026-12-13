import type { Database, Scope } from "@kerpa/backend";

import { GeneratedApi } from "./api.generated.ts";

/**
 * The transport facade.
 *
 * Every table getter and the `blueprintApply` capability come from
 * `api.generated.ts`. This file exists so the project owns a place to add
 * routes the schema cannot describe; today it needs none.
 */
export class Api extends GeneratedApi {
  constructor(db: Database, scope?: Scope | null) {
    super(db, scope);
  }
}
