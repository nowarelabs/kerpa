import { isRowidPrimaryKey } from "./ColumnRules.js";
import { scanSql } from "./sql.js";
import { SchemaError, type SchemaBody, type TableSchema } from "./types.js";

export function schemaDdl(schema: SchemaBody): string[] {
  const statements = schema.tables.map(tableDdl);

  for (const table of schema.tables) {
    for (const index of table.indexes) {
      if (index.sql !== undefined) {
        statements.push(
          storedDdl(index.sql, "index", /^\s*create\s+(?:unique\s+)?index\b/i, index.name),
        );
      } else {
        if (index.partial || index.columns.length === 0) {
          throw new SchemaError(
            "INDEX_DEFINITION_REQUIRED",
            `Index ${index.name} needs its original SQL to preserve expressions or a WHERE predicate.`,
          );
        }
        statements.push(
          `CREATE ${index.unique ? "UNIQUE " : ""}INDEX ${quoteIdentifier(index.name)} ON ${quoteIdentifier(table.name)} (${index.columns.map(quoteIdentifier).join(", ")});`,
        );
      }
    }
  }

  for (const view of schema.views ?? []) {
    statements.push(storedDdl(view.sql, "view", /^\s*create\s+view\b/i, view.name));
  }
  return statements;
}

/** One column's declaration, without a trailing comma. */
export function columnDdl(table: TableSchema, column: TableSchema["columns"][number]): string {
  const compositeKey = table.primaryKey.length > 1;
  const type = column.type === "" ? "BLOB" : column.type;
  if (!/^[A-Za-z0-9_ ]+(?:\(\s*\d+\s*(?:,\s*\d+\s*)?\))?$/.test(type)) {
    throw new SchemaError(
      "UNSAFE_DECLARED_TYPE",
      `Unsafe declared type for ${table.name}.${column.name}.`,
    );
  }
  const parts = [`${quoteIdentifier(column.name)} ${type}`];
  if (!compositeKey && table.primaryKey.includes(column.name)) {
    parts.push("PRIMARY KEY");
    if (column.autoIncrement) parts.push("AUTOINCREMENT");
    if (!column.nullable && !isRowidPrimaryKey(table, column)) parts.push("NOT NULL");
  } else if (!column.nullable) {
    parts.push("NOT NULL");
  }
  if (column.default !== null) {
    if (column.generated !== null) {
      throw new SchemaError(
        "INVALID_COLUMN",
        `${table.name}.${column.name} cannot have both DEFAULT and a generated expression.`,
      );
    }
    parts.push(`DEFAULT ${expression(column.default, `${table.name}.${column.name} default`)}`);
  }
  if (column.generated !== null) {
    parts.push(
      `GENERATED ALWAYS AS (${expression(column.generated.expression, `${table.name}.${column.name} generated expression`)}) ${column.generated.stored ? "STORED" : "VIRTUAL"}`,
    );
  }
  return parts.join(" ");
}

function tableDdl(table: TableSchema): string {
  const compositeKey = table.primaryKey.length > 1;
  const columns = table.columns.map((column) => columnDdl(table, column));
  if (compositeKey) {
    columns.push(`PRIMARY KEY (${table.primaryKey.map(quoteIdentifier).join(", ")})`);
  }
  for (const unique of table.uniques) {
    if (unique.length > 0) columns.push(`UNIQUE (${unique.map(quoteIdentifier).join(", ")})`);
  }
  for (const foreignKey of table.foreignKeys) {
    columns.push(foreignKeyDdl(foreignKey));
  }
  const suffix = [table.strict ? "STRICT" : "", table.withoutRowid ? "WITHOUT ROWID" : ""].filter(
    Boolean,
  );
  return `CREATE TABLE ${quoteIdentifier(table.name)} (${columns.join(", ")})${suffix.length ? ` ${suffix.join(", ")}` : ""};`;
}

function foreignKeyDdl(foreignKey: TableSchema["foreignKeys"][number]): string {
  const parts = [
    `FOREIGN KEY (${foreignKey.columns.map(quoteIdentifier).join(", ")})`,
    `REFERENCES ${quoteIdentifier(foreignKey.table)}${
      foreignKey.toColumns.length > 0
        ? ` (${foreignKey.toColumns.map(quoteIdentifier).join(", ")})`
        : ""
    }`,
  ];
  if (foreignKey.onDelete !== null) parts.push(`ON DELETE ${foreignKey.onDelete.toUpperCase()}`);
  if (foreignKey.onUpdate !== null) parts.push(`ON UPDATE ${foreignKey.onUpdate.toUpperCase()}`);
  if (foreignKey.deferred) {
    parts.push(
      foreignKey.initiallyDeferred
        ? "DEFERRABLE INITIALLY DEFERRED"
        : "DEFERRABLE INITIALLY IMMEDIATE",
    );
  }
  return parts.join(" ");
}

function expression(sql: string, label: string): string {
  const scan = scanSql(sql);
  if (
    scan.diagnostics.length > 0 ||
    scan.tokens.some(
      (token) =>
        token.kind === "semicolon" || token.kind === "placeholder" || token.kind === "positional",
    )
  ) {
    throw new SchemaError("UNSAFE_EXPRESSION", `Unsafe SQL expression for ${label}.`);
  }
  return sql.trim();
}

function storedDdl(sql: string, kind: "index" | "view", pattern: RegExp, name: string): string {
  const statement = sql.trim().replace(/;\s*$/, "");
  const scan = scanSql(statement);
  if (
    scan.diagnostics.length > 0 ||
    scan.tokens.some((token) => token.kind === "semicolon") ||
    !pattern.test(statement)
  ) {
    throw new SchemaError(
      "INVALID_DDL",
      `Invalid stored CREATE ${kind.toUpperCase()} statement for ${name}.`,
    );
  }
  return `${statement};`;
}

export function quoteIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}
