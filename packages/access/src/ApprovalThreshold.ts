// One amount-based approval rule.
//
// A threshold is inclusive: an amount equal to it requires approval. The value
// is application data, so currencies, rounding and tax policy stay in the app.

import { AccessError } from "./AccessError.js";

export class ApprovalThreshold {
  readonly action: string;
  readonly amount: number;

  constructor(action: string, amount: number) {
    if (action === "") throw new AccessError("INVALID_ACTION", "A threshold needs an action.");
    if (!Number.isFinite(amount) || amount < 0) {
      throw new AccessError(
        "INVALID_THRESHOLD",
        "A threshold amount must be finite and non-negative.",
      );
    }

    this.action = action;
    this.amount = amount;
  }

  /** True only when the caller supplied an amount at or above the threshold. */
  requires(amount: number | undefined): boolean {
    return amount !== undefined && amount >= this.amount;
  }
}
