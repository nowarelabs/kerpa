// The CRUD services for one table.
//
// A service is a thin, validated adapter over the planner: it asks for a plan,
// runs it through `this.db`, and turns a missing row into a problem. It imports
// no transport and no application module, so the same class serves Cap'n Web,
// HTTP or an in-process call.

import { Paths } from "./Paths.js";
import { TableOperations, type TableOperation } from "./TableOperations.js";
import { Emitter } from "./Emitter.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";
import type { TableShape } from "./TableShape.js";

export class ServiceEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly shape: TableShape,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    return TableOperations.supported(this.shape).map(({ operation, file }) => ({
      path: this.serviceFile(this.shape, file),
      content: this.content(operation),
    }));
  }

  /** One service, for a caller that wants to inspect or test a single file. */
  one(operation: TableOperation): GeneratedFile {
    const entry = TableOperations.supported(this.shape).find(
      (candidate) => candidate.operation === operation,
    );
    if (entry === undefined) {
      throw new Error(`${this.shape.table.name} does not support ${operation}.`);
    }
    return {
      path: this.serviceFile(this.shape, entry.file),
      content: this.content(operation),
    };
  }

  private content(operation: TableOperation): string {
    const planner = Paths.relativeSpecifier(
      this.serviceFile(this.shape, "create.service.ts"),
      this.config.layout.plannerFile,
    );
    const backend = this.config.backendImport;
    const tableImport = `import { table, type ${this.shape.newRowType}, type ${this.shape.patchType}, type ${this.shape.rowType} } from "./table.ts";`;
    const createImport = `import { table, type ${this.shape.newRowType}, type ${this.shape.rowType} } from "./table.ts";`;
    const header = this.banner(`The ${operation} operation for ${this.shape.table.name}.`);

    switch (operation) {
      case "create":
        return `${header}import { ProblemFactory, Results, TableCodecs, TableService, type Result } from "${backend}";
import { planner } from "${planner}";
${createImport}

export class ${this.shape.prefix}CreateService extends TableService {
  protected async handle(input: ${this.shape.newRowType}): Promise<Result<${this.shape.rowType}>> {
    const plan = planner.insertPlan(table, input, this.scope);
    if (!plan.ok) return plan;
    const saved = await this.db.get<${this.shape.rowType}>(plan.value.sql, plan.value.args);
    if (!saved.ok) return saved;
    if (!saved.value) {
      return Results.fail(
        ProblemFactory.standard.problem("INTERNAL_ERROR", "The insert did not return a row."),
      );
    }
    return Results.ok(TableCodecs.decodeRow<${this.shape.rowType}>(table, saved.value));
  }
}
`;

      case "read":
        return `${header}import { ProblemFactory, Results, RpcInput, TableCodecs, TableService, type Result } from "${backend}";
import { planner } from "${planner}";
import { table, type ${this.shape.rowType} } from "./table.ts";

export class ${this.shape.prefix}ReadService extends TableService {
  protected async handle(input: { id: ${this.shape.idType} }): Promise<Result<${this.shape.rowType}>> {
    const plan = planner.byPrimaryKeyPlan(table, RpcInput.id(input), this.scope);
    if (!plan.ok) return plan;
    const found = await this.db.get<${this.shape.rowType}>(plan.value.sql, plan.value.args);
    if (!found.ok) return found;
    if (!found.value) return Results.fail(ProblemFactory.standard.notFound(table.name));
    return Results.ok(TableCodecs.decodeRow<${this.shape.rowType}>(table, found.value));
  }
}
`;

      case "update":
        return `${header}import { ProblemFactory, Results, RpcInput, TableCodecs, TableService, type Result } from "${backend}";
import { planner } from "${planner}";
import { table, type ${this.shape.patchType}, type ${this.shape.rowType} } from "./table.ts";

export class ${this.shape.prefix}UpdateService extends TableService {
  protected async handle(input: { id: ${this.shape.idType}; patch: ${this.shape.patchType} }): Promise<Result<${this.shape.rowType}>> {
    const plan = planner.updatePlan(table, RpcInput.id(input), RpcInput.patch(input), this.scope);
    if (!plan.ok) return plan;
    const saved = await this.db.get<${this.shape.rowType}>(plan.value.sql, plan.value.args);
    if (!saved.ok) return saved;
    if (!saved.value) return Results.fail(ProblemFactory.standard.notFound(table.name));
    return Results.ok(TableCodecs.decodeRow<${this.shape.rowType}>(table, saved.value));
  }
}
`;

      case "upsert":
        return `${header}import { ProblemFactory, Results, TableCodecs, TableService, type Result } from "${backend}";
import { planner } from "${planner}";
import { table, type ${this.shape.newRowType}, type ${this.shape.rowType} } from "./table.ts";

export class ${this.shape.prefix}UpsertService extends TableService {
  protected async handle(input: ${this.shape.newRowType}): Promise<Result<${this.shape.rowType}>> {
    const plan = planner.upsertPlan(table, input, this.scope);
    if (!plan.ok) return plan;
    const saved = await this.db.get<${this.shape.rowType}>(plan.value.sql, plan.value.args);
    if (!saved.ok) return saved;
    if (!saved.value) {
      return Results.fail(
        ProblemFactory.standard.problem("INTERNAL_ERROR", "The upsert did not return a row."),
      );
    }
    return Results.ok(TableCodecs.decodeRow<${this.shape.rowType}>(table, saved.value));
  }
}
`;

      case "delete":
        return `${header}import { ProblemFactory, Results, RpcInput, TableCodecs, TableService, type Result } from "${backend}";
import { planner } from "${planner}";
import { table } from "./table.ts";

export class ${this.shape.prefix}DeleteService extends TableService {
  protected async handle(input: { id: ${this.shape.idType} }): Promise<Result<{ id: ${this.shape.idType}; deleted: boolean }>> {
    const id = RpcInput.id(input);
    const plan = planner.deletePlan(table, id, this.scope);
    if (!plan.ok) return plan;
    const result = await this.db.run(plan.value.sql, plan.value.args);
    if (!result.ok) return result;
    if (result.value.changes === 0) return Results.fail(ProblemFactory.standard.notFound(table.name));
    return Results.ok({ id: id as ${this.shape.idType}, deleted: true });
  }
}
`;

      case "findBy":
        return `${header}import { ProblemFactory, Results, TableCodecs, TableService, type Result } from "${backend}";
import { planner } from "${planner}";
import { table, type ${this.shape.rowType} } from "./table.ts";

export class ${this.shape.prefix}FindByService extends TableService {
  protected async handle(input: {
    column: keyof ${this.shape.rowType} & string;
    value: string | number | null;
  }): Promise<Result<${this.shape.rowType}>> {
    const plan = planner.findByPlan(table, input, this.scope);
    if (!plan.ok) return plan;
    const found = await this.db.get<${this.shape.rowType}>(plan.value.sql, plan.value.args);
    if (!found.ok) return found;
    if (!found.value) return Results.fail(ProblemFactory.standard.notFound(table.name));
    return Results.ok(TableCodecs.decodeRow<${this.shape.rowType}>(table, found.value));
  }
}
`;

      case "query":
        return `${header}import { Results, RowDecoder, TableCodecs, TableService, type Page, type QueryInput, type Result } from "${backend}";
import { planner } from "${planner}";
import { table, type ${this.shape.rowType} } from "./table.ts";

export class ${this.shape.prefix}QueryService extends TableService {
  protected async handle(input: QueryInput<${this.shape.rowType}> = {}): Promise<Result<Page<${this.shape.rowType}>>> {
    const plan = planner.queryPlans(table, input, this.scope);
    if (!plan.ok) return plan;
    const batch = await this.db.batch([
      { sql: plan.value.countSql, args: plan.value.countArgs },
      { sql: plan.value.selectSql, args: plan.value.selectArgs },
    ]);
    if (!batch.ok) return batch;
    const count = RowDecoder.first<{ total: number }>(batch.value[0]!);
    const rows = RowDecoder.all<Record<string, unknown>>(batch.value[1]!).map((row) =>
      TableCodecs.decodeRow<${this.shape.rowType}>(table, row),
    );
    const total = Number(count?.total ?? 0);
    return Results.ok({
      rows,
      total,
      limit: plan.value.limit,
      offset: plan.value.offset,
      hasMore: plan.value.offset + rows.length < total,
    });
  }
}
`;
    }
  }
}
