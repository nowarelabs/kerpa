// One table's metadata and row types.
//
// `TableMeta` is data the planner reads, and the interfaces are what a service
// and its adapter speak. Keeping them in one generated module means the SQL
// planner and the TypeScript surface can never drift apart.

import { Naming } from "./Naming.js";
import { TableShape } from "./TableShape.js";
import { Emitter } from "./Emitter.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";

export class TableEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly shape: TableShape,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    const table = this.shape.table;
    const rows = table.columns
      .map(
        (column) =>
          `  ${Naming.quoteKey(column.name)}: ${TableShape.columnType(this.config, table, column)};`,
      )
      .join("\n");

    const newRows = table.columns
      .filter((column) => this.shape.writable.includes(column.name))
      .map((column) => {
        const optional =
          column.nullable ||
          this.shape.defaults[column.name] !== undefined ||
          this.shape.databaseDefaults.includes(column.name);
        return `  ${Naming.quoteKey(column.name)}${optional ? "?" : ""}: ${TableShape.columnType(this.config, table, column)};`;
      })
      .join("\n");

    const defaults = this.record(
      Object.entries(this.shape.defaults).map(([column, strategy]) => [
        column,
        JSON.stringify(strategy),
      ]),
    );
    const normalisers =
      Object.keys(this.shape.normalisers).length === 0
        ? ""
        : `\n  normalisers: ${this.record(
            Object.entries(this.shape.normalisers).map(([column, tag]) => [
              column,
              JSON.stringify(tag),
            ]),
          )},`;

    const codecs =
      Object.keys(this.shape.codecs).length === 0
        ? ""
        : `\n  codecs: ${this.record(
            Object.entries(this.shape.codecs).map(([column, codec]) => [
              column,
              JSON.stringify(codec),
            ]),
          )},`;
    const updatedAt =
      this.shape.updatedAt === undefined
        ? ""
        : `\n  updatedAt: ${JSON.stringify(this.shape.updatedAt)},`;

    const immutable = [...table.primaryKey, ...this.shape.generated]
      .map((name) => JSON.stringify(name))
      .join(" | ");
    const patch =
      immutable.length === 0
        ? `export type ${this.shape.patchType} = Partial<${this.shape.rowType}>;`
        : `export type ${this.shape.patchType} = Partial<Omit<${this.shape.rowType}, ${immutable}>>;`;

    const content = `${this.banner(`Table metadata and row types for ${table.name}.`)}import type { TableMeta } from "${this.config.backendImport}";

export const table: TableMeta = {
  name: ${JSON.stringify(table.name)},
  primaryKey: ${this.stringList(table.primaryKey)},
  columns: ${this.stringList(this.shape.columns)},
  nullable: ${this.stringList(this.shape.nullable)},
  databaseDefaults: ${this.stringList(this.shape.databaseDefaults)},
  generated: ${this.stringList(this.shape.generated)},
  writable: ${this.stringList(this.shape.writable)},
  defaults: ${defaults},${normalisers}${codecs}${updatedAt}${this.shape.scope === undefined ? "" : `\n  scope: ${JSON.stringify(this.shape.scope)},`}
};

export interface ${this.shape.rowType} {
${rows}
}

export interface ${this.shape.newRowType} {
${newRows}
}

${patch}
`;

    return [{ path: this.tableFile(this.shape), content }];
  }
}
