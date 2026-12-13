// The project-owned API client.
//
// `client.generated.ts` carries one typed table client per table. The only
// handwritten method is the capability: applying a change set.

import type { ClientCallOptions } from "./client.generated.ts";
import { GeneratedClient } from "./client.generated.ts";
import type { ApplyChangeSetInput, ApplyChangeSetResult } from "./use_cases/apply_change_set.ts";

export class Client extends GeneratedClient {
  /** Apply a change set; the backend validates and commits it atomically. */
  applyChangeSet(
    input: ApplyChangeSetInput,
    options?: ClientCallOptions,
  ): Promise<ApplyChangeSetResult> {
    return this.invoker.call<ApplyChangeSetResult>("blueprintApply.apply", input, options);
  }
}
