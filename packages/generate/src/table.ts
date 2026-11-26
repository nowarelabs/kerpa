// The generated shape of one table.
//
// Everything here is derived from the canonical schema plus the resolved
// policy in `config.ts`. Emitters only read this object, which keeps a table's
// interfaces, metadata and RPC types in agreement.

import type { ColumnSchema, TableSchema } from "@kerpa/schema";

import { GenerateError, apiGetter, type GeneratedStrategy, type ResolvedConfig } from "./config.js";
import { pascal } from "./naming.js";

export interface TableShape {
  table: TableSchema;
  /** `sales_summary` -> `SalesSummary`. */
  prefix: string;
  /** The getter on the generated API facade. */
  getter: string;
  rowType: string;
  newRowType: string;
  patchType: string;
  /** The TypeScript type of the single primary-key value. */
  idType: string;
  columns: string[];
  nullable: string[];
  defaults: Record<string, GeneratedStrategy>;
  normalisers: Record<string, string>;
  /** Query needs a primary key to order by. */
  supportsQuery: boolean;
  /** Read/update/upsert/delete address a row by one primary-key value. */
  supportsCrud: boolean;
}

const AFFINITY_TYPES: Record<ColumnSchema["affinity"], string> = {
  integer: "number",
  real: "number",
  numeric: "number",
  text: "string",
  blob: "ArrayBuffer",
  any: "unknown",
};

export function shapeTable(config: ResolvedConfig, table: TableSchema): TableShape {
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

  for (const key of table.primaryKey) {
    if (!names.has(key)) {
      throw new GenerateError(
        "MISSING_PRIMARY_KEY",
        `Table ${table.name} has a primary key ${key} that is not one of its columns.`,
      );
    }
  }

  const overrides = config.types[table.name] ?? {};
  for (const column of Object.keys(overrides)) {
    if (!names.has(column)) {
      throw new GenerateError(
        "UNKNOWN_TYPE_OVERRIDE",
        `types.${table.name}.${column} does not name a column.`,
      );
    }
  }

  const defaults: Record<string, GeneratedStrategy> = {};
  const normalisers: Record<string, string> = {};

  for (const column of table.columns) {
    const strategy = config.defaults(table, column);
    if (strategy !== null && strategy !== undefined) {
      if (strategy !== "ulid" && strategy !== "now") {
        throw new GenerateError(
          "INVALID_DEFAULT",
          `defaults(${table.name}.${column.name}) returned ${String(strategy)}.`,
        );
      }
      defaults[column.name] = strategy;
    }

    const tag = config.normaliser(table, column);
    if (tag !== null && tag !== undefined) {
      if (!config.normaliserTags.includes(tag)) {
        throw new GenerateError(
          "UNKNOWN_NORMALISER",
          `normaliser(${table.name}.${column.name}) returned "${tag}", which is not in normaliserTags.`,
        );
      }
      normalisers[column.name] = tag;
    }
  }

  const prefix = pascal(table.name);
  const primaryKey = table.primaryKey;
  const keyColumn = table.columns.find((column) => column.name === primaryKey[0]);
  const idType =
    keyColumn === undefined
      ? "string"
      : AFFINITY_TYPES[keyColumn.affinity] === "number"
        ? "number"
        : "string";

  return {
    table,
    prefix,
    getter: apiGetter(table.name),
    rowType: `${prefix}Row`,
    newRowType: `${prefix}NewRow`,
    patchType: `${prefix}Patch`,
    idType,
    columns: table.columns.map((column) => column.name),
    nullable: table.columns.filter((column) => column.nullable).map((column) => column.name),
    defaults,
    normalisers,
    supportsQuery: primaryKey.length >= 1,
    supportsCrud: primaryKey.length === 1,
  };
}

/** The TypeScript type for a column, honouring `types` overrides. */
export function columnType(
  config: ResolvedConfig,
  table: TableSchema,
  column: ColumnSchema,
): string {
  const override = config.types[table.name]?.[column.name];
  const base = override ?? AFFINITY_TYPES[column.affinity];
  return column.nullable ? `${base} | null` : base;
}

/** The union of primary-key names, for `Omit<Row, ...>`. */
export function primaryKeyUnion(table: TableSchema): string {
  return table.primaryKey.map((key) => JSON.stringify(key)).join(" | ");
}
