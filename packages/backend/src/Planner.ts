// SQL planners for generated services.
//
// Every identifier comes from `TableMeta` and is quoted. Every value is bound.
// There is no string interpolation of caller-supplied data. Callers are
// untrusted, so every plan validates its input and returns a Result.
//
// The planner composes the stages that each do one thing: `WriteGate`,
// `TableInput`, `GeneratedDefaults`, `TableNormaliser` and `QueryPlanner`.

import { GeneratedDefaults } from "./GeneratedDefaults.js";
import { NormaliserRegistry } from "./NormaliserRegistry.js";
import { PageWindow } from "./PageWindow.js";
import { PlanStage } from "./PlanStage.js";
import { QueryPlanner } from "./QueryPlanner.js";
import { Results } from "./Results.js";
import { Scopes, type Scope } from "./Scope.js";
import { SqlIdentifier } from "./SqlIdentifier.js";
import type { SqlValue } from "./SqlTypes.js";
import { TableCodecs } from "./TableCodecs.js";
import { TableInput } from "./TableInput.js";
import { TableNormaliser } from "./TableNormaliser.js";
import { Ulid } from "./Ulid.js";
import { WriteGate } from "./WriteGate.js";
import type { Plan, PlannerOptions, QueryPlans } from "./plans.js";
import type { QueryInput, TableMeta } from "./table.js";
import type { Result } from "./types.js";

export class Planner extends PlanStage {
  /** The default planner: built-in normalisers, no blocked writes. */
  static readonly standard = new Planner();

  readonly defaultLimit: number;
  readonly maxLimit: number;
  /** When true, a scoped table cannot be queried without a scope. */
  readonly requireScope: boolean;

  private readonly gate: WriteGate;
  private readonly defaults: GeneratedDefaults;
  private readonly normaliser: TableNormaliser;
  private readonly query: QueryPlanner;
  private readonly clock: () => number;

  constructor(options: PlannerOptions = {}) {
    super();
    const window = new PageWindow(options.defaultLimit, options.maxLimit);
    this.defaultLimit = window.defaultLimit;
    this.maxLimit = window.maxLimit;
    this.requireScope = options.requireScope ?? false;

    this.clock = options.now ?? (() => Date.now());
    this.gate = new WriteGate(options.blockedWrites ?? {});
    this.defaults = new GeneratedDefaults(options.id ?? (() => Ulid.generate()), this.clock);
    this.normaliser = new TableNormaliser(options.normalisers ?? NormaliserRegistry.builtIn);
    this.query = new QueryPlanner(this.normaliser, window);
  }

  /** The quoted form of a column name, after checking it exists on the table. */
  assertColumn(meta: TableMeta, name: unknown): Result<string> {
    return new TableInput(meta, this.problems).column(name);
  }

  /** Applies table normalisers to a partial row without binding it. */
  normaliseRow(meta: TableMeta, row: Record<string, unknown>): Result<Record<string, unknown>> {
    return this.normaliser.row(meta, row);
  }

  /** INSERT ... RETURNING *. */
  insertPlan(meta: TableMeta, input: unknown, scope?: Scope | null): Result<Plan> {
    const writable = this.gate.assert(meta, "create");
    if (!writable.ok) return writable;

    const resolved = Scopes.resolve(meta, scope, this.requireScope);
    if (!resolved.ok) return resolved;

    const table = new TableInput(meta, this.problems);
    const object = table.object(input, "input");
    if (!object.ok) return object;

    const scoped = Scopes.apply(object.value, resolved.value);
    if (!scoped.ok) return scoped;

    const { row } = this.defaults.fill(meta, scoped.value);
    const normalised = this.normaliser.row(meta, row);
    if (!normalised.ok) return normalised;
    const encoded = TableCodecs.encodeRow(meta, normalised.value);

    const keys = table.columns(encoded, "input", true);
    if (!keys.ok) return keys;

    const complete = table.complete(encoded);
    if (!complete.ok) return complete;
    if (keys.value.length === 0) {
      return Results.ok({
        sql: `INSERT INTO ${SqlIdentifier.quote(meta.name)} DEFAULT VALUES RETURNING *`,
        args: [],
      });
    }

    return Results.ok({
      sql: `INSERT INTO ${SqlIdentifier.quote(meta.name)} (${keys.value.map(SqlIdentifier.quote).join(", ")})
            VALUES (${keys.value.map(() => "?").join(", ")}) RETURNING *`,
      args: keys.value.map((key) => encoded[key] as SqlValue),
    });
  }

  /** SELECT * by primary key. */
  byPrimaryKeyPlan(meta: TableMeta, id: unknown, scope?: Scope | null): Result<Plan> {
    const resolved = Scopes.resolve(meta, scope, this.requireScope);
    if (!resolved.ok) return resolved;

    const table = new TableInput(meta, this.problems);
    const value = table.key(id);
    if (!value.ok) return value;

    const scoped = Scopes.clause(resolved.value);
    return Results.ok({
      sql: `SELECT * FROM ${SqlIdentifier.quote(meta.name)} WHERE ${SqlIdentifier.quote(table.primaryKey)} = ?${scoped.sql}`,
      args: [value.value, ...scoped.args],
    });
  }

  /** UPDATE ... WHERE pk = ? RETURNING *. */
  updatePlan(meta: TableMeta, id: unknown, patch: unknown, scope?: Scope | null): Result<Plan> {
    const writable = this.gate.assert(meta, "update");
    if (!writable.ok) return writable;

    const resolved = Scopes.resolve(meta, scope, this.requireScope);
    if (!resolved.ok) return resolved;

    const table = new TableInput(meta, this.problems);
    const value = table.key(id);
    if (!value.ok) return value;

    const initial = table.columns(patch, "patch", true);
    if (!initial.ok) return initial;

    const key = table.primaryKey;
    if (initial.value.includes(key)) {
      return this.rejectField(
        key,
        "VALIDATION_ERROR",
        `"${key}" is immutable and cannot be updated.`,
        `"${key}" is immutable.`,
      );
    }

    if (initial.value.length === 0) {
      return this.reject("VALIDATION_ERROR", `${meta.name}: no columns to update.`);
    }

    const scoped = Scopes.apply(
      { ...((patch ?? {}) as Record<string, unknown>) },
      resolved.value,
    );
    if (!scoped.ok) return scoped;

    // `updatedAt` is touched on every update unless the caller supplied it.
    if (
      meta.updatedAt !== undefined &&
      meta.writable.includes(meta.updatedAt) &&
      scoped.value[meta.updatedAt] === undefined
    ) {
      scoped.value[meta.updatedAt] = this.clock();
    }

    const normalised = this.normaliser.row(meta, scoped.value);
    if (!normalised.ok) return normalised;
    const encoded = TableCodecs.encodeRow(meta, normalised.value);

    const keys = table.columns(encoded, "patch", true);
    if (!keys.ok) return keys;
    if (keys.value.length === 0) {
      return this.reject("VALIDATION_ERROR", `${meta.name}: no columns to update.`);
    }

    const clause = Scopes.clause(resolved.value);
    return Results.ok({
      sql: `UPDATE ${SqlIdentifier.quote(meta.name)}
               SET ${keys.value.map((name) => `${SqlIdentifier.quote(name)} = ?`).join(", ")}
             WHERE ${SqlIdentifier.quote(key)} = ?${clause.sql} RETURNING *`,
      args: [
        ...keys.value.map((name) => encoded[name] as SqlValue),
        value.value,
        ...clause.args,
      ],
    });
  }

  /** INSERT ... ON CONFLICT (pk) DO UPDATE ... RETURNING *. */
  upsertPlan(meta: TableMeta, input: unknown, scope?: Scope | null): Result<Plan> {
    const writable = this.gate.assert(meta, "upsert");
    if (!writable.ok) return writable;

    const resolved = Scopes.resolve(meta, scope, this.requireScope);
    if (!resolved.ok) return resolved;

    const table = new TableInput(meta, this.problems);
    const object = table.object(input, "input");
    if (!object.ok) return object;

    const scoped = Scopes.apply(object.value, resolved.value);
    if (!scoped.ok) return scoped;

    const { row, generated } = this.defaults.fill(meta, scoped.value);
    if (meta.updatedAt !== undefined && meta.writable.includes(meta.updatedAt)) {
      row[meta.updatedAt] = this.clock();
    }
    const normalised = this.normaliser.row(meta, row);
    if (!normalised.ok) return normalised;
    const encoded = TableCodecs.encodeRow(meta, normalised.value);

    const keys = table.columns(encoded, "input", true);
    if (!keys.ok) return keys;

    const complete = table.complete(encoded);
    if (!complete.ok) return complete;

    const key = table.primaryKey;
    if (!keys.value.includes(key)) {
      return this.rejectField(key, "MISSING_REQUIRED_FIELD", `"${key}" is required for an upsert.`);
    }

    // Defaults only seed the INSERT side; an existing row keeps its created_at
    // and any other generated column. The updatedAt column is the exception:
    // every upsert refreshes it.
    const updates = keys.value.filter(
      (name) => name !== key && (!generated.includes(name) || name === meta.updatedAt),
    );
    const quotedKey = SqlIdentifier.quote(key);
    const conflict = updates.length
      ? updates
          .map((name) => `${SqlIdentifier.quote(name)} = excluded.${SqlIdentifier.quote(name)}`)
          .join(", ")
      : `${quotedKey} = excluded.${quotedKey}`;

    return Results.ok({
      sql: `INSERT INTO ${SqlIdentifier.quote(meta.name)} (${keys.value.map(SqlIdentifier.quote).join(", ")})
            VALUES (${keys.value.map(() => "?").join(", ")})
            ON CONFLICT (${quotedKey}) DO UPDATE SET ${conflict}
            RETURNING *`,
      args: keys.value.map((name) => encoded[name] as SqlValue),
    });
  }

  /** DELETE by primary key. */
  deletePlan(meta: TableMeta, id: unknown, scope?: Scope | null): Result<Plan> {
    const writable = this.gate.assert(meta, "delete");
    if (!writable.ok) return writable;

    const resolved = Scopes.resolve(meta, scope, this.requireScope);
    if (!resolved.ok) return resolved;

    const table = new TableInput(meta, this.problems);
    const value = table.key(id);
    if (!value.ok) return value;

    const clause = Scopes.clause(resolved.value);
    return Results.ok({
      sql: `DELETE FROM ${SqlIdentifier.quote(meta.name)} WHERE ${SqlIdentifier.quote(table.primaryKey)} = ?${clause.sql}`,
      args: [value.value, ...clause.args],
    });
  }

  /** SELECT the first row matching one column. */
  findByPlan(meta: TableMeta, input: unknown, scope?: Scope | null): Result<Plan> {
    const resolved = Scopes.resolve(meta, scope, this.requireScope);
    if (!resolved.ok) return resolved;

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

    const value = table.value(
      TableCodecs.bind(meta, object.value.column as string, normalised.value),
      "value",
    );
    if (!value.ok) return value;

    const match = value.value === null ? `${column.value} IS NULL` : `${column.value} = ?`;
    const clause = Scopes.clause(resolved.value);
    return Results.ok({
      sql: `SELECT * FROM ${SqlIdentifier.quote(meta.name)}
             WHERE ${match}${clause.sql}
             ORDER BY ${SqlIdentifier.quote(table.primaryKey)}
             LIMIT 1`,
      args: [...(value.value === null ? [] : [value.value]), ...clause.args],
    });
  }

  /** Count + page query for equality filters and a whitelisted ORDER BY. */
  queryPlans<Row>(
    meta: TableMeta,
    input: QueryInput<Row> | null | undefined,
    scope?: Scope | null,
  ): Result<QueryPlans> {
    const resolved = Scopes.resolve(meta, scope, this.requireScope);
    if (!resolved.ok) return resolved;
    return this.query.plan(meta, input, resolved.value);
  }
}
