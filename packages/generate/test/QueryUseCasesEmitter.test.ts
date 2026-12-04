import { describe, expect, it } from "vite-plus/test";

import type { Schema } from "@kerpa/schema";

import { ApiEmitter } from "../src/ApiEmitter.js";
import { ConfigResolver } from "../src/ConfigResolver.js";
import { QueryPolicyEmitter } from "../src/QueryPolicyEmitter.js";
import { QueryRpcEmitter } from "../src/QueryRpcEmitter.js";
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

describe("generated query policies", () => {
  it("emits one created-once validator and mapper per query", () => {
    const config = ConfigResolver.resolve({ schema, queries });
    const files = new QueryPolicyEmitter(config).emit();

    expect(files.map((file) => file.path)).toEqual([
      "src/use_cases/queries/maintenance.ts",
      "src/use_cases/queries/mutations_sale_insert.ts",
      "src/use_cases/queries/revenue_by_day.ts",
      "src/use_cases/queries/sync_cursor_for.ts",
    ]);
    expect(files.every((file) => file.mode === "create")).toBe(true);

    const revenue = files.find((file) => file.path.endsWith("revenue_by_day.ts"));
    expect(revenue?.content).toContain("export type RevenueByDayInput = RevenueByDayParams;");
    expect(revenue?.content).toContain("export class RevenueByDayValidator");
    expect(revenue?.content).toContain("export class RevenueByDayMapper");
    expect(revenue?.content).toContain('from "../../db/queries/revenue_by_day.sql"');
  });
});

describe("generated query use cases", () => {
  it("validates and maps before running each statement", () => {
    const config = ConfigResolver.resolve({ schema, queries });
    const [file] = new QueryUseCasesEmitter(config).emit();

    expect(file?.path).toBe("src/use_cases/queries.generated.ts");
    expect(file?.content).toContain("export class GeneratedQueries extends UseCase");
    expect(file?.content).toContain(
      'import qRevenueByDay, { type RevenueByDayRow } from "../db/queries/revenue_by_day.sql";',
    );
    expect(file?.content).toContain(
      'import { RevenueByDayValidator, RevenueByDayMapper, type RevenueByDayInput } from "./queries/revenue_by_day.ts";',
    );
    expect(file?.content).toContain(
      "revenueByDay(input: RevenueByDayInput): Promise<Result<RevenueByDayRow[]>>",
    );
    expect(file?.content).toContain(
      "mutationsSaleInsert(input: MutationsSaleInsertInput): Promise<Result<MutationsSaleInsertRow>>",
    );
    expect(file?.content).toContain(
      "syncCursorFor(input: SyncCursorForInput): Promise<Result<SyncCursorForRow | null>>",
    );
    expect(file?.content).toContain(
      "maintenance(input: MaintenanceInput = {}): Promise<Result<RunResult>>",
    );
    expect(file?.content).toContain("const checked = new RevenueByDayValidator().validate(input);");
    expect(file?.content).toContain(
      "return this.db.query(qRevenueByDay, new RevenueByDayMapper().toParams(checked.value));",
    );
  });

  it("emits nothing when there are no queries", () => {
    const config = ConfigResolver.resolve({ schema });
    expect(new QueryUseCasesEmitter(config).emit()).toEqual([]);
    expect(new QueryPolicyEmitter(config).emit()).toEqual([]);
    expect(new QueryRpcEmitter(config).emit()).toEqual([]);
  });

  it("exposes the transport adapter from the generated API facade", () => {
    const config = ConfigResolver.resolve({ schema, queries });
    const [file] = new ApiEmitter(config, []).emit();

    expect(file?.content).toContain('import { QueriesRpc } from "./rpcs/queries.generated.ts";');
    expect(file?.content).toContain("readonly #queries: QueriesRpc;");
    expect(file?.content).toContain("get queries(): QueriesRpc");
    expect(file?.content).toContain("this.#queries = new QueriesRpc(db);");
  });

  it("generates an RpcTarget that delegates to the query use cases", () => {
    const config = ConfigResolver.resolve({ schema, queries });
    const [file] = new QueryRpcEmitter(config).emit();

    expect(file?.path).toBe("src/rpcs/queries.generated.ts");
    expect(file?.content).toContain('import { RpcTarget } from "capnweb";');
    expect(file?.content).toContain("export class QueriesRpc extends RpcTarget");
    expect(file?.content).toContain(
      'import { GeneratedQueries } from "../use_cases/queries.generated.ts";',
    );
    expect(file?.content).toContain(
      "revenueByDay(input: RevenueByDayInput): Promise<Result<RevenueByDayRow[]>>",
    );
    expect(file?.content).toContain("return this.#queries.revenueByDay(input);");
    expect(file?.content).toContain(
      "syncCursorFor(input: SyncCursorForInput): Promise<Result<SyncCursorForRow | null>>",
    );
  });

  it("keeps mutations and exec statements off the transport", () => {
    const config = ConfigResolver.resolve({ schema, queries });
    const [file] = new QueryRpcEmitter(config).emit();

    expect(file?.content).not.toContain("mutationsSaleInsert");
    expect(file?.content).not.toContain("maintenance");
    expect(file?.content).not.toContain("MutationsSaleInsertInput");
    expect(file?.content).not.toContain("RunResult");
  });
});
