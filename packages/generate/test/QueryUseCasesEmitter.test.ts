import { describe, expect, it } from "vite-plus/test";

import type { Schema } from "@kerpa/schema";

import { ApiEmitter } from "../src/ApiEmitter.js";
import { ConfigResolver } from "../src/ConfigResolver.js";
import { QueryUseCasesEmitter } from "../src/QueryUseCasesEmitter.js";
import type { QueryDescriptor } from "../src/types.js";

const schema: Schema = { tables: [], fingerprint: "test" };

const queries: QueryDescriptor[] = [
  {
    file: "src/db/queries/revenue_by_day.sql",
    typeName: "RevenueByDay",
    cardinality: "many",
    params: ["store_id", "from_at", "to_at"],
  },
  {
    file: "src/db/queries/mutations/sale_insert.sql",
    typeName: "MutationsSaleInsert",
    cardinality: "one",
    params: ["id"],
  },
  {
    file: "src/db/queries/sync_cursor_for.sql",
    typeName: "SyncCursorFor",
    cardinality: "maybeOne",
    params: ["store_id", "peer"],
  },
  {
    file: "src/db/queries/maintenance.sql",
    typeName: "Maintenance",
    cardinality: "exec",
    params: [],
  },
];

describe("generated query use cases", () => {
  it("wraps every typed query with its parameter and cardinality contract", () => {
    const config = ConfigResolver.resolve({ schema, queries });
    const [file] = new QueryUseCasesEmitter(config).emit();

    expect(file?.path).toBe("src/use_cases/queries.generated.ts");
    expect(file?.content).toContain("export class GeneratedQueries extends UseCase");
    expect(file?.content).toContain("import qRevenueByDay, { type RevenueByDayParams, type RevenueByDayRow }");
    expect(file?.content).toContain(
      "revenueByDay(params: RevenueByDayParams): Promise<Result<RevenueByDayRow[]>>",
    );
    expect(file?.content).toContain(
      "mutationsSaleInsert(params: MutationsSaleInsertParams): Promise<Result<MutationsSaleInsertRow>>",
    );
    expect(file?.content).toContain(
      "syncCursorFor(params: SyncCursorForParams): Promise<Result<SyncCursorForRow | null>>",
    );
    expect(file?.content).toContain("maintenance(params: MaintenanceParams = {}): Promise<Result<RunResult>>");
    expect(file?.content).toContain("return this.run(() => this.db.query(qRevenueByDay, params));");
  });

  it("emits nothing when there are no queries", () => {
    const config = ConfigResolver.resolve({ schema });
    expect(new QueryUseCasesEmitter(config).emit()).toEqual([]);
  });

  it("exposes the class from the generated API facade", () => {
    const config = ConfigResolver.resolve({ schema, queries });
    const [file] = new ApiEmitter(config, []).emit();

    expect(file?.content).toContain('import { GeneratedQueries } from "./use_cases/queries.generated.ts";');
    expect(file?.content).toContain("readonly #queries: GeneratedQueries;");
    expect(file?.content).toContain("get queries(): GeneratedQueries");
    expect(file?.content).toContain("this.#queries = new GeneratedQueries(db);");
  });
});
