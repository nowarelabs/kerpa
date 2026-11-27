// Validates peer acknowledgment sequences against the page window `(fromSeq, lastSeq]`.
//
// Prevents out-of-range or zero-progress acknowledgments from advancing the
// cursor and skipping or stalling events.

import { ProblemFactory, Results, type ProblemDetails, type Result } from "@kerpa/backend";

export interface AckWindowRange {
  fromSeq: number;
  lastSeq: number;
}

export interface AckDecision {
  ackedSeq: number;
  partial: boolean;
}

export class AckWindow {
  static validate(range: AckWindowRange, ackedSeq: number): Result<AckDecision> {
    const { fromSeq, lastSeq } = range;
    if (!Number.isInteger(ackedSeq) || ackedSeq < fromSeq || ackedSeq > lastSeq) {
      return Results.fail(
        ProblemFactory.standard.problem(
          "SERVICE_UNAVAILABLE",
          `Peer acknowledged ${ackedSeq}, outside the sent window (${fromSeq}..${lastSeq}].`,
        ),
      );
    }

    if (ackedSeq === fromSeq) {
      return Results.fail(
        ProblemFactory.standard.problem(
          "SERVICE_UNAVAILABLE",
          "Peer acknowledged none of the sent page.",
        ),
      );
    }

    return Results.ok({
      ackedSeq,
      partial: ackedSeq < lastSeq,
    });
  }

  /**
   * Extracts a valid partial ack sequence from a conflict/state-transition
   * problem when the peer already persisted part of the page.
   */
  static partialFromProblem(range: AckWindowRange, problem: ProblemDetails): number | undefined {
    const candidate = (problem as ProblemDetails & { ackedSeq?: unknown }).ackedSeq;
    if (
      problem.code === "INVALID_STATE_TRANSITION" &&
      typeof candidate === "number" &&
      Number.isInteger(candidate) &&
      candidate > range.fromSeq &&
      candidate <= range.lastSeq
    ) {
      return candidate;
    }
    return undefined;
  }
}
