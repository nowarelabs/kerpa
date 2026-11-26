// The default normaliser rule.
//
// A tag is only chosen when the application registered it, so generated
// metadata cannot name a normaliser that `normalisers.ts` does not provide.

import type { ColumnSchema, TableSchema } from "@kerpa/schema";

export class NormaliserInference {
  /**
   * Ids stay untouched, phone/email/sku columns get the matching tag when the
   * application registered it, and every other text column gets `text`.
   */
  static of(tags: string[], table: TableSchema, column: ColumnSchema): string | null {
    if (column.affinity !== "text") return null;
    if (column.primaryKey || column.name === "id") return null;

    if (/phone|msisdn/i.test(column.name)) return tags.includes("phone") ? "phone" : null;
    if (/email/i.test(column.name)) return tags.includes("email") ? "email" : null;
    if (column.name === "sku") return tags.includes("sku") ? "sku" : null;
    return tags.includes("text") ? "text" : null;
  }
}
