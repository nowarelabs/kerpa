// Scope and guard for a scheduler/transport cell.
//
// A Durable Object base lives in the platform package (`cloudflare:workers`).
// This base carries only what every cell needs: the database, the name the cell
// was addressed by, and the guard. A platform cell composes it or copies it.

import type { Database } from "./Database";
import { Guard } from "./Guard";
import { Guarded } from "./Guarded";

export interface CellContext {
  readonly id: { readonly name?: string | null };
}

export abstract class CellBase<TEnv = unknown> extends Guarded {
  protected readonly ctx: CellContext;
  protected readonly env: TEnv;

  constructor(
    ctx: CellContext,
    env: TEnv,
    db: Database,
    guard: Guard = Guard.standard,
  ) {
    super(db, guard);
    this.ctx = ctx;
    this.env = env;
  }

  /** The name a cell was addressed by, for example the store id. */
  protected get scope(): string | null {
    return this.ctx.id.name ?? null;
  }
}
