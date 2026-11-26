// The operations one table supports.
//
// A table with a single-column primary key gets full CRUD; a composite key gets
// reads only; a table without a primary key gets metadata only. Every emitter
// asks this class instead of repeating the rule.

import type { TableShape } from "./TableShape.js";

export type TableOperation =
  | "create"
  | "read"
  | "update"
  | "upsert"
  | "delete"
  | "findBy"
  | "query";

export interface OperationFile {
  operation: TableOperation;
  file: string;
}

export class TableOperations {
  private static readonly ALL: readonly OperationFile[] = [
    { operation: "create", file: "create.service.ts" },
    { operation: "read", file: "read.service.ts" },
    { operation: "update", file: "update.service.ts" },
    { operation: "upsert", file: "upsert.service.ts" },
    { operation: "delete", file: "delete.service.ts" },
    { operation: "findBy", file: "find-by.service.ts" },
    { operation: "query", file: "query.service.ts" },
  ];

  static supported(shape: TableShape): OperationFile[] {
    return TableOperations.ALL.filter(({ operation }) => {
      if (operation === "query" || operation === "findBy") return shape.supportsQuery;
      return shape.supportsCrud;
    });
  }

  static names(shape: TableShape): TableOperation[] {
    return TableOperations.supported(shape).map(({ operation }) => operation);
  }
}
