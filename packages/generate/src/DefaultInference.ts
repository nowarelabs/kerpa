// The default generated-value rule.
//
// It mirrors the conventions every Kerpa project uses: a text `id` primary key
// is a ULID, `created_at`/`updated_at` default to the current epoch in
// milliseconds, and a column with a SQL default is left to the database.

import type { ColumnSchema, TableSchema } from "@kerpa/schema";

import type { GeneratedStrategy } from "./types.js";

export class DefaultInference {
  static of(table: TableSchema, column: ColumnSchema): GeneratedStrategy | null {
    if (column.default !== null) return null;

    if (column.primaryKey && table.primaryKey.length === 1 && column.name === "id") {
      if (column.affinity === "text") return "ulid";
      if (column.affinity === "integer" && column.autoIncrement) return null;
    }

    if (
      (column.name === "created_at" || column.name === "updated_at") &&
      (column.affinity === "integer" || column.affinity === "numeric")
    ) {
      return "now";
    }

    return null;
  }
}
