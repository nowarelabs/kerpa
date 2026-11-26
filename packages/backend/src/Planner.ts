// SQL planners for generated services.
//
// Every identifier comes from `TableMeta` and is quoted. Every value is bound.
// There is no string interpolation of caller-supplied data. Callers are
// untrusted, so every plan validates its input and returns a Result.
//
// The planner composes the stages that each do one thing: `WriteGate`,
// `TableInput`, `GeneratedDefaults`, `TableNormaliser` and `QueryPlanner`.

import { GeneratedDefaults } from "./GeneratedDefaults";
import { NormaliserRegistry } from "./NormaliserRegistry";
import { PageWindow } from "./PageWindow";
import { PlanStage } from "./PlanStage";
import { QueryPlanner } from "./QueryPlanner";
import { Results } from "./Results";
import { SqlIdentifier } from "./SqlIdentifier";
import type { SqlValue } from "./SqlTypes";
import { TableInput } from "./TableInput";
import { TableNormaliser } from "./TableNormaliser";
import { Ulid } from "./Ulid";
import { WriteGate } from "./WriteGate";
import type { Plan, PlannerOptions, QueryPlans } from "./plans";
import type { QueryInput, TableMeta } from "./table";
import type { Result } from "./types";

export class Planner extends PlanStage {
  /** The default planner: built-in normalisers, no blocked writes. */
  static readonly standard = new Planner();

  readonly defaultLimit: number;
  readonly maxLimit: number;

  private readonly gate: WriteGate;
  private readonly defaults: GeneratedDefaults;
  private readonly normaliser: TableNormaliser;
  private readonly query: QueryPlanner;

  constructor(options: PlannerOptions = {}) {
    super();
    const window = new PageWindow(options.defaultLimit, options.maxLimit);
    this.defaultLimit = window.defaultLimit;
    this.maxLimit = window.maxLimit;

    this.gate = new WriteGate(options.blockedWrites ?? {});
    this.defaults = new GeneratedDefaults(
      options.id ?? (() => Ulid.generate()),
      options.now ?? (() => Date.now()),
    );
    this.normaliser = new TableNormaliser(
      options.normalisers ?? NormaliserRegistry.builtIn,
    );
    this.query = new QueryPlanner(this.normaliser, window);
  }

  /** The quoted form of a column name, after checking it exists on the table. */
  assertColumn(meta: TableMeta, name: unknown): Result<string> {
    return new TableInput(meta, this.problems).column(name);
  }

  /** INSERT ... RETURNING *. */
  insertPlan(meta: TableMeta, input: unknown): Result<Plan> {
    const writable = this.gate.assert(meta, "create");
    if (!writable.ok) return writable;

    const table = new TableInput(meta, this.problems);
    const object = table.object(input, "input");
    if (!object.ok) return object;

    const { row } = this.defaults.fill(meta, object.value);
    const normalised = this.normaliser.row(meta, row);
    if (!normalised.ok) return normalised;

    const keys = table.columns(normalised.value, "input");
    if (!keys.ok) return keys;

    const complete = table.complete(normalised.value);
    if (!complete.ok) return complete;
    if (keys.value.length === 0) {
      return this.reject(
        "VALIDATION_ERROR",
        `${meta.name}: no columns to insert.`,
      );
    }

    return Results.ok({
      sql: `INSERT INTO ${SqlIdentifier.quote(meta.name)} (${keys.value.map(SqlIdentifier.quote).join(", ")})
            VALUES (${keys.value.map(() => "?").join(", ")}) RETURNING *`,
      args: keys.value.map((key) => normalised.value[key] as SqlValue),
    });
  }

  /** SELECT * by primary key. */
  byPrimaryKeyPlan(meta: TableMeta, id: unknown): Result<Plan> {
    const table = new TableInput(meta, this.problems);
    const value = table.key(id);
    if (!value.ok) return value;

    return Results.ok({
      sql: `SELECT * FROM ${SqlIdentifier.quote(meta.name)} WHERE ${SqlIdentifier.quote(table.primaryKey)} = ?`,
      args: [value.value],
    });
  }

  /** UPDATE ... WHERE pk = ? RETURNING *. */
  updatePlan(meta: TableMeta, id: unknown, patch: unknown): Result<Plan> {
    const writable = this.gate.assert(meta, "update");
    if (!writable.ok) return writable;

    const table = new TableInput(meta, this.problems);
    const value = table.key(id);
    if (!value.ok) return value;

    const keys = table.columns(patch, "patch");
    if (!keys.ok) return keys;

    const key = table.primaryKey;
    if (keys.value.includes(key)) {
      return this.rejectField(
        key,
        "VALIDATION_ERROR",
        `"${key}" is immutable and cannot be updated.`,
        `"${key}" is immutable.`,
      );
    }
    if (keys.value.length === 0) {
      return this.reject(
        "VALIDATION_ERROR",
        `${meta.name}: no columns to update.`,
      );
    }

    const normalised = this.normaliser.row(
      meta,
      patch as Record<string, unknown>,
    );
    if (!normalised.ok) return normalised;

    return Results.ok({
      sql: `UPDATE ${SqlIdentifier.quote(meta.name)}
               SET ${keys.value.map((name) => `${SqlIdentifier.quote(name)} = ?`).join(", ")}
             WHERE ${SqlIdentifier.quote(key)} = ? RETURNING *`,
      args: [
        ...keys.value.map((name) => normalised.value[name] as SqlValue),
        value.value,
      ],
    });
  }

  /** INSERT ... ON CONFLICT (pk) DO UPDATE ... RETURNING *. */
  upsertPlan(meta: TableMeta, input: unknown): Result<Plan> {
    const writable = this.gate.assert(meta, "upsert");
    if (!writable.ok) return writable;

    const table = new TableInput(meta, this.problems);
    const object = table.object(input, "input");
    if (!object.ok) return object;

    const { row, generated } = this.defaults.fill(meta, object.value);
    const normalised = this.normaliser.row(meta, row);
    if (!normalised.ok) return normalised;

    const keys = table.columns(normalised.value, "input");
    if (!keys.ok) return keys;

    const complete = table.complete(normalised.value);
    if (!complete.ok) return complete;

    const key = table.primaryKey;
    if (!keys.value.includes(key)) {
      return this.rejectField(
        key,
        "MISSING_REQUIRED_FIELD",
        `"${key}" is required for an upsert.`,
      );
    }

    // Defaults only seed the INSERT side; an existing row keeps its created_at
    // and any other generated column.
    const updates = keys.value.filter(
      (name) => name !== key && !generated.includes(name),
    );
    const quotedKey = SqlIdentifier.quote(key);
    const conflict = updates.length
      ? updates
          .map(
            (name) =>
              `${SqlIdentifier.quote(name)} = excluded.${SqlIdentifier.quote(name)}`,
          )
          .join(", ")
      : `${quotedKey} = excluded.${quotedKey}`;

    return Results.ok({
      sql: `INSERT INTO ${SqlIdentifier.quote(meta.name)} (${keys.value.map(SqlIdentifier.quote).join(", ")})
            VALUES (${keys.value.map(() => "?").join(", ")})
            ON CONFLICT (${quotedKey}) DO UPDATE SET ${conflict}
            RETURNING *`,
      args: keys.value.map((name) => normalised.value[name] as SqlValue),
    });
  }

  /** DELETE by primary key. */
  deletePlan(meta: TableMeta, id: unknown): Result<Plan> {
    const writable = this.gate.assert(meta, "delete");
    if (!writable.ok) return writable;

    const table = new TableInput(meta, this.problems);
    const value = table.key(id);
    if (!value.ok) return value;

    return Results.ok({
      sql: `DELETE FROM ${SqlIdentifier.quote(meta.name)} WHERE ${SqlIdentifier.quote(table.primaryKey)} = ?`,
      args: [value.value],
    });
  }

  /** SELECT the first row matching one column. */
  findByPlan(meta: TableMeta, input: unknown): Result<Plan> {
    const table = new TableInput(meta, this.problems);
    const object = table.object(input, "input");
    if (!object.ok) return object;

    const column = table.column(object.value.column);
    if (!column.ok) return column;

    const normalised = this.normaliser.value(
      meta,
      object.value.column as string,
      object.value.value,
    );
    if (!normalised.ok) return normalised;

    const value = table.value(normalised.value, "value");
    if (!value.ok) return value;

    const match =
      value.value === null ? `${column.value} IS NULL` : `${column.value} = ?`;
    return Results.ok({
      sql: `SELECT * FROM ${SqlIdentifier.quote(meta.name)}
             WHERE ${match}
             ORDER BY ${SqlIdentifier.quote(table.primaryKey)}
             LIMIT 1`,
      args: value.value === null ? [] : [value.value],
    });
  }

  /** Count + page query for equality filters and a whitelisted ORDER BY. */
  queryPlans<Row>(
    meta: TableMeta,
    input: QueryInput<Row> | null | undefined,
  ): Result<QueryPlans> {
    return this.query.plan(meta, input);
  }
}
