// Invariant runner contract for `kerpa verify` and `kerpa check`.
//
// Projects declare structural invariants as `Invariant` objects in
// `kerpa.config.ts` or compose the built-in checks from `@kerpa/testing`.

export interface InvariantFinding {
  code?: string;
  file?: string;
  line?: number;
  column?: number;
  message: string;
}

export interface InvariantResult {
  name: string;
  ok: boolean;
  summary: string;
  findings: InvariantFinding[];
}

export interface InvariantContext {
  root: string;
}

export interface Invariant {
  readonly name: string;
  run(context: InvariantContext): Promise<InvariantResult> | InvariantResult;
}

export class InvariantRunner {
  constructor(private readonly invariants: readonly Invariant[]) {}

  async runAll(context: InvariantContext): Promise<{
    ok: boolean;
    results: InvariantResult[];
  }> {
    const results: InvariantResult[] = [];
    for (const invariant of this.invariants) {
      results.push(await invariant.run(context));
    }
    return {
      ok: results.every((r) => r.ok),
      results,
    };
  }
}
