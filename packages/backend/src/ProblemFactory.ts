// Builds Problem Details documents around one catalog.
//
// A factory is closed over its catalog, so two applications in one process
// cannot accidentally share problem types or an error logger. `standard` is the
// catalog every Kerpa project starts with.

import { DefaultProblems, type DefaultProblemCode } from "./DefaultProblems";
import { ErrorMapper } from "./ErrorMapper";
import type {
  ProblemCatalog,
  ProblemDefinition,
  ProblemDetails,
  ProblemFieldError,
  ProblemInit,
  ProblemSink,
} from "./types";

export class ProblemFactory<P extends string = string> implements ProblemSink {
  static readonly standard: ProblemFactory<DefaultProblemCode> =
    new ProblemFactory({
      prefix: DefaultProblems.prefix,
      problems: DefaultProblems.catalog,
    });

  private readonly mapper: ErrorMapper;

  constructor(private readonly catalog: ProblemCatalog<P>) {
    this.mapper = new ErrorMapper(this, catalog.onUnhandled);
  }

  problem(code: P, detail: string, init: ProblemInit = {}): ProblemDetails {
    const { status, title, slug } = this.definition(code);
    const document: ProblemDetails = {
      type: `${this.catalog.prefix}${slug}`,
      title,
      status,
      detail,
      code,
    };

    const { errors, ...extensions } = init;
    if (init.instance !== undefined) document.instance = init.instance;
    if (errors !== undefined && errors.length > 0) document.errors = errors;
    for (const [key, value] of Object.entries(extensions)) {
      if (key !== "instance" && key !== "errors" && value !== undefined)
        document[key] = value;
    }
    return document;
  }

  fieldProblem(field: string, code: P, detail: string): ProblemFieldError {
    return { field, code, detail };
  }

  notFound(resource: string, detail?: string): ProblemDetails {
    return this.problem(
      "RESOURCE_NOT_FOUND" as P,
      detail ?? `The requested ${resource} record was not found.`,
    );
  }

  /** Maps an unexpected throw to a safe problem document. */
  fromError(error: unknown): ProblemDetails {
    return this.mapper.map(error);
  }

  private definition(code: P): ProblemDefinition {
    const found = this.catalog.problems[code] as ProblemDefinition | undefined;
    const fallback = this.catalog.problems["INTERNAL_ERROR" as P] as
      | ProblemDefinition
      | undefined;
    return (
      found ??
      fallback ?? {
        status: 500,
        title: "Internal server error",
        slug: "internal-error",
      }
    );
  }
}
