// A use case with an explicit authorization step.
//
// Generated query and capability use cases own one operation. A mutation is a
// write path that also needs a policy decision before it touches the database.
// This base makes that decision impossible to forget: `mutate()` runs
// `authorize()` first and never reaches `execute()` when it refuses.

import { Guarded } from "./Guarded.js";
import { Results } from "./Results.js";
import type { Result } from "./types.js";

export interface MutationActor {
  readonly id: string;
  readonly roles: readonly string[];
  readonly permissions?: readonly string[];
}

export interface MutationContext {
  readonly actor: MutationActor | null;
  readonly scope: string | null;
}

export abstract class MutationUseCase<TInput, TOutput> extends Guarded {
  /** Decide whether this actor may perform this mutation. */
  protected abstract authorize(input: TInput, context: MutationContext): Promise<Result<true>>;

  /** Perform the write. Only reached after `authorize()` allows it. */
  protected abstract execute(input: TInput, context: MutationContext): Promise<Result<TOutput>>;

  /** The public entry point: authorize, then execute, never rejecting. */
  mutate(input: TInput, context: MutationContext): Promise<Result<TOutput>> {
    return this.run(async () => {
      const allowed = await this.authorize(input, context);
      if (!allowed.ok) return allowed;
      return this.execute(input, context);
    });
  }
}

/** The default authorizer: signed-in actors only. */
export abstract class AuthenticatedMutation<TInput, TOutput> extends MutationUseCase<
  TInput,
  TOutput
> {
  protected override authorize(
    _input: TInput,
    context: MutationContext,
  ): Promise<Result<true>> {
    if (context.actor === null) {
      return Promise.resolve(
        Results.fail({
          type: "https://kerpa.dev/problems/unauthorized",
          title: "Unauthorized",
          status: 401,
          detail: "A signed-in actor is required.",
          code: "UNAUTHORIZED_ERROR",
        }),
      );
    }
    return Promise.resolve(Results.ok(true));
  }
}
