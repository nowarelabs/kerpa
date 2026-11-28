import type { SchemaBody, TableSchema } from "./types.js";

export function schemaDdl(schema: SchemaBody): string[] {
  return schema.tables.map(tableDdl);
}

function tableDdl(table: TableSchema): string {
  const compositeKey = table.primaryKey.length > 1;
  const columns = table.columns.map((column) => {
    const type = column.type === "" ? "BLOB" : column.type;
    if (!/^[A-Za-z0-9_ ]+(?:\(\s*\d+\s*(?:,\s*\d+\s*)?\))?$/.test(type)) {
      throw new Error(`Unsafe declared type for ${table.name}.${column.name}.`);
    }
    const parts = [`${quoteIdentifier(column.name)} ${type}`];
    if (!compositeKey && table.primaryKey.includes(column.name)) {
      parts.push("PRIMARY KEY");
      if (column.autoIncrement) parts.push("AUTOINCREMENT");
    } else if (!column.nullable) {
      parts.push("NOT NULL");
    }
    return parts.join(" ");
  });
  if (compositeKey) {
    columns.push(`PRIMARY KEY (${table.primaryKey.map(quoteIdentifier).join(", ")})`);
  }
  const suffix = [table.strict ? "STRICT" : "", table.withoutRowid ? "WITHOUT ROWID" : ""].filter(
    Boolean,
  );
  return `CREATE TABLE ${quoteIdentifier(table.name)} (${columns.join(", ")})${suffix.length ? ` ${suffix.join(", ")}` : ""};`;
}

function quoteIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}
