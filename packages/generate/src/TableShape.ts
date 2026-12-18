// The generated shape of one table.
//
// Everything here is derived from the canonical schema plus the resolved
// policy. Emitters only read this object, which keeps a table's interfaces,
// metadata and RPC types in agreement, and validates the table once instead of
// in every emitter.

import { isRowidPrimaryKey, type ColumnSchema, type TableSchema } from "@kerpa/schema";

import { Naming } from "./Naming.js";
import { GenerateError } from "./GenerateError.js";
import type { ColumnCodec, GeneratedStrategy, ResolvedConfig, ValidationRule } from "./types.js";

const AFFINITY_TYPES: Record<ColumnSchema["affinity"], string> = {
  integer: "number",
  real: "number",
  numeric: "number",
  text: "string",
  blob: "ArrayBuffer",
  any: "unknown",
};

export class TableShape {
  readonly table: TableSchema;
  /** `sales_summary` -> `SalesSummary`. */
  readonly prefix: string;
  /** The getter on the generated API facade. */
  readonly getter: string;
  readonly rowType: string;
  readonly newRowType: string;
  readonly patchType: string;
  /** The TypeScript type of the single primary-key value. */
  readonly idType: string;
  readonly columns: string[];
  readonly nullable: string[];
  readonly databaseDefaults: string[];
  readonly generated: string[];
  readonly writable: string[];
  readonly defaults: Record<string, GeneratedStrategy>;
  readonly normalisers: Record<string, string>;
  readonly codecs: Record<string, ColumnCodec>;
  /** Column refreshed on every update and upsert. */
  readonly updatedAt?: string;
  /** The tenant/store column, when this table is scoped. */
  readonly scope?: string;
  /** Generated field rules, including application overrides. */
  readonly rules: Record<string, ValidationRule>;
  /** Query needs a primary key to order by. */
  readonly supportsQuery: boolean;
  /** Read/update/upsert/delete address a row by one primary-key value. */
  readonly supportsCrud: boolean;

  constructor(config: ResolvedConfig, table: TableSchema) {
    this.assertColumns(table);
    this.assertPrimaryKey(table);

    const overrides = config.types[table.name] ?? {};
    for (const column of Object.keys(overrides)) {
      if (!table.columns.some((candidate) => candidate.name === column)) {
        throw new GenerateError(
          "UNKNOWN_TYPE_OVERRIDE",
          `types.${table.name}.${column} does not name a column.`,
        );
      }
    }

    this.defaults = {};
    this.normalisers = {};
    for (const column of table.columns) {
      const strategy = config.defaults(table, column);
      if (strategy !== null && strategy !== undefined) {
        if (column.generated !== null) {
          throw new GenerateError(
            "INVALID_DEFAULT",
            `defaults(${table.name}.${column.name}) cannot generate a computed column.`,
          );
        }
        if (strategy !== "ulid" && strategy !== "now") {
          throw new GenerateError(
            "INVALID_DEFAULT",
            `defaults(${table.name}.${column.name}) returned ${String(strategy)}.`,
          );
        }
        this.defaults[column.name] = strategy;
      }

      const tag = config.normaliser(table, column);
      if (tag !== null && tag !== undefined) {
        if (!config.normaliserTags.includes(tag)) {
          throw new GenerateError(
            "UNKNOWN_NORMALISER",
            `normaliser(${table.name}.${column.name}) returned "${tag}", which is not in normaliserTags.`,
          );
        }
        this.normalisers[column.name] = tag;
      }
    }

    this.table = table;
    this.prefix = Naming.pascal(table.name);
    this.getter = Naming.apiGetter(table.name);
    this.rowType = `${this.prefix}Row`;
    this.newRowType = `${this.prefix}NewRow`;
    this.patchType = `${this.prefix}Patch`;
    this.idType = TableShape.idType(table);
    this.columns = table.columns.map((column) => column.name);
    this.nullable = table.columns.filter((column) => column.nullable).map((column) => column.name);
    this.generated = table.columns
      .filter((column) => column.generated !== null)
      .map((column) => column.name);
    this.writable = table.columns
      .filter((column) => column.generated === null)
      .map((column) => column.name);
    this.databaseDefaults = table.columns
      .filter((column) => TableShape.hasDatabaseDefault(table, column))
      .map((column) => column.name);
    this.supportsQuery = table.primaryKey.length >= 1;
    this.supportsCrud = table.primaryKey.length === 1;
    this.codecs = { ...(config.codecs[table.name] ?? {}) };
    this.updatedAt = config.updatedAt[table.name];
    this.scope = TableShape.scopeOf(config, table);
    this.rules = TableShape.rulesOf(config, table, this);
  }

  private static scopeOf(config: ResolvedConfig, table: TableSchema): string | undefined {
    const scoping = config.scoping;
    if (scoping === undefined) return undefined;
    if (scoping.tables !== undefined && !scoping.tables.includes(table.name)) return undefined;
    return table.columns.some((column) => column.name === scoping.column)
      ? scoping.column
      : undefined;
  }

  private static rulesOf(
    config: ResolvedConfig,
    table: TableSchema,
    shape: Pick<TableShape, "defaults" | "databaseDefaults" | "writable">,
  ): Record<string, ValidationRule> {
    const overrides = config.validators[table.name] ?? {};
    const rules: Record<string, ValidationRule> = {};

    for (const column of table.columns) {
      if (column.generated !== null) continue;
      const override = overrides[column.name];
      const required =
        !column.nullable &&
        shape.writable.includes(column.name) &&
        !shape.databaseDefaults.includes(column.name) &&
        shape.defaults[column.name] === undefined;
      const rule: ValidationRule = {
        type: TableShape.kindOf(column),
        nullable: column.nullable,
        required,
        ...override,
      };
      rules[column.name] = rule;
    }

    return rules;
  }

  private static kindOf(column: ColumnSchema): ValidationRule["type"] {
    switch (column.affinity) {
      case "integer":
        return "integer";
      case "real":
      case "numeric":
        return "number";
      case "text":
        return "string";
      case "blob":
        return "blob";
      case "any":
        return "unknown";
    }
  }

  private static hasDatabaseDefault(table: TableSchema, column: ColumnSchema): boolean {
    return column.default !== null || column.autoIncrement || isRowidPrimaryKey(table, column);
  }

  /** The TypeScript type for a column, honouring `types` overrides. */
  static columnType(config: ResolvedConfig, table: TableSchema, column: ColumnSchema): string {
    const override = config.types[table.name]?.[column.name];
    const base = override ?? AFFINITY_TYPES[column.affinity];
    return column.nullable ? `${base} | null` : base;
  }

  private static idType(table: TableSchema): string {
    const column = table.columns.find((candidate) => candidate.name === table.primaryKey[0]);
    if (column === undefined) return "string";
    return AFFINITY_TYPES[column.affinity] === "number" ? "number" : "string";
  }

  private assertColumns(table: TableSchema): void {
    if (table.columns.length === 0) {
      throw new GenerateError("EMPTY_TABLE", `Table ${table.name} has no columns.`);
    }

    const names = new Set<string>();
    for (const column of table.columns) {
      if (names.has(column.name)) {
        throw new GenerateError(
          "DUPLICATE_COLUMN",
          `Table ${table.name} declares ${column.name} twice.`,
        );
      }
      names.add(column.name);
    }
  }

  private assertPrimaryKey(table: TableSchema): void {
    const names = new Set(table.columns.map((column) => column.name));
    for (const key of table.primaryKey) {
      if (!names.has(key)) {
        throw new GenerateError(
          "MISSING_PRIMARY_KEY",
          `Table ${table.name} has a primary key ${key} that is not one of its columns.`,
        );
      }
    }
  }
}
