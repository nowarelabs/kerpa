// Serialises problems and results for the HTTP boundary (`Response` is a
// workerd global).

import type { ProblemDetails, Result } from "./types";

export class HttpResponses {
  /** An RFC 9457 `application/problem+json` response. */
  static problem(details: ProblemDetails, instance?: string): Response {
    const body =
      instance !== undefined && details.instance === undefined
        ? { ...details, instance }
        : details;
    return new Response(JSON.stringify(body), {
      status: details.status,
      headers: {
        "content-type": "application/problem+json; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  }

  /** `200 { ok, value }` for a success, an RFC 9457 error for a failure. */
  static result(
    result: Result<unknown>,
    instance?: string,
    status = 200,
  ): Response {
    if (!result.ok) return HttpResponses.problem(result.problem, instance);
    return Response.json(result, {
      status,
      headers: { "cache-control": "no-store" },
    });
  }
}
