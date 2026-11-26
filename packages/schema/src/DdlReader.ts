// A focused reader for SQLite DDL.
//
// It handles the statements a schema migration uses: CREATE TABLE, CREATE
// INDEX, DROP TABLE, DROP INDEX and the common ALTER TABLE forms. Views,
// triggers and data statements are ignored. It is the fallback for CI and for
// projects without a migrated database; `DatabaseReader` is the accurate
// source when a database exists.

import { AlterTableApplier } from "./AlterTableApplier";
import { IndexStatements } from "./IndexStatements";
import { SchemaReader } from "./SchemaReader";
import { SqlSource } from "./SqlSource";
import { TableBodyParser } from "./TableBodyParser";
import { SchemaError, type SchemaBody, type TableSchema } from "./types";

interface DdlStatement {
  kind:
    | "create-table"
    | "drop-table"
    | "alter-table"
    | "create-index"
    | "drop-index";
  /** The offset just past the statement's leading keywords. */
  after: number;
  unique: boolean;
}

export class DdlReader extends SchemaReader {
  private static readonly STATEMENT =
    /\b(create\s+(?:temp(?:orary)?\s+)?table|drop\s+table|alter\s+table|create\s+(?:unique\s+)?index|drop\s+index)\b/gi;

  constructor(private readonly sql: string) {
    super();
  }

  /** Several migration files, replayed in filename order. */
  static fromFiles(files: Array<{ name: string; sql: string }>): DdlReader {
    return new DdlReader(
      [...files]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((file) => file.sql)
        .join("\n"),
    );
  }

  override load(): SchemaBody {
    const source = SqlSource.of(this.sql);
    const tables = new Map<string, TableSchema>();
    const alter = new AlterTableApplier(tables, source);
    const indexes = new IndexStatements(tables, source);

    for (const statement of this.statements(source)) {
      switch (statement.kind) {
        case "create-table": {
          const table = this.createTable(source, statement.after);
          tables.set(table.name, table);
          break;
        }
        case "drop-table":
          this.dropTable(source, tables, statement.after);
          break;
        case "alter-table":
          alter.apply(statement.after);
          break;
        case "create-index":
          indexes.create(statement.after, statement.unique);
          break;
        case "drop-index":
          indexes.drop(statement.after);
          break;
      }
    }

    return { tables: [...tables.values()] };
  }

  private statements(source: SqlSource): DdlStatement[] {
    return [...source.masked.matchAll(DdlReader.STATEMENT)].map((match) => {
      const keyword = match[1]!.toLowerCase();
      return {
        kind: DdlReader.kindOf(keyword),
        after: match.index + match[0].length,
        unique: /\bunique\b/i.test(keyword),
      };
    });
  }

  private createTable(source: SqlSource, after: number): TableSchema {
    let pos = source.skipSpace(after);
    const ifNotExists = /^if\s+not\s+exists\b/i.exec(source.masked.slice(pos));
    if (ifNotExists) pos += ifNotExists[0].length;

    const { name, end } = source.readQualifiedName(pos);
    if (!name) {
      throw new SchemaError(
        "INVALID_TABLE",
        "CREATE TABLE is missing a table name.",
      );
    }

    const open = source.masked.indexOf("(", end);
    if (open === -1) {
      throw new SchemaError(
        "INVALID_TABLE",
        `CREATE TABLE ${name} has no column list.`,
      );
    }
    const close = source.matchingParen(open);
    if (close === -1) {
      throw new SchemaError(
        "INVALID_TABLE",
        `CREATE TABLE ${name} has an unclosed column list.`,
      );
    }

    const suffix = source.text.slice(close + 1, source.statementEnd(close));
    return new TableBodyParser(
      name,
      source.slice(open + 1, close),
      /\bstrict\b/i.test(suffix),
      /\bwithout\s+rowid\b/i.test(suffix),
    ).parse();
  }

  private dropTable(
    source: SqlSource,
    tables: Map<string, TableSchema>,
    after: number,
  ): void {
    let pos = source.skipSpace(after);
    const ifExists = /^if\s+exists\b/i.exec(source.masked.slice(pos));
    if (ifExists) pos += ifExists[0].length;

    const name = source.readQualifiedName(pos).name;
    if (name) tables.delete(name);
  }

  private static kindOf(keyword: string): DdlStatement["kind"] {
    if (keyword.startsWith("create") && keyword.includes("table"))
      return "create-table";
    if (keyword.startsWith("drop") && keyword.includes("table"))
      return "drop-table";
    if (keyword.startsWith("alter")) return "alter-table";
    if (keyword.startsWith("create")) return "create-index";
    return "drop-index";
  }
}
