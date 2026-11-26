// The foreign-key graph.
//
// Tables are nodes and foreign keys are undirected edges. The graph keeps the
// declared direction of every edge, so a consumer can tell belongs-to from
// has-many and can express a join path in either direction.

import type { SchemaBody } from "./types.js";

export interface RelationEdge {
  /** The table that owns the foreign key. */
  from: string;
  columns: string[];
  /** The table the key points at. */
  to: string;
  toColumns: string[];
}

export interface RelationStep {
  edge: RelationEdge;
  /** True when the step travels from the referenced table to the owner. */
  reverse: boolean;
}

export class RelationGraph {
  /** Every edge, sorted by source, columns and target. */
  readonly edges: RelationEdge[];
  /** table -> edges whose foreign key lives on that table. */
  readonly belongsTo: Record<string, RelationEdge[]> = {};
  /** table -> edges that point at that table. */
  readonly hasMany: Record<string, RelationEdge[]> = {};

  /** Tables without relations still get empty entry lists. */
  constructor(schema: SchemaBody) {
    this.edges = RelationGraph.collectEdges(schema);

    const names = new Set(schema.tables.map((table) => table.name));
    for (const edge of this.edges) {
      names.add(edge.from);
      names.add(edge.to);
    }
    for (const name of [...names].sort((a, b) => a.localeCompare(b))) {
      this.belongsTo[name] = [];
      this.hasMany[name] = [];
    }

    for (const edge of this.edges) {
      this.belongsTo[edge.from]?.push(edge);
      this.hasMany[edge.to]?.push(edge);
    }
  }

  /**
   * The shortest chain between two tables, or null when they are disconnected.
   *
   * A step records both the edge and whether it was traversed against the
   * declared direction, which is what a `has_many :through` query needs.
   */
  findPath(from: string, to: string): RelationStep[] | null {
    if (from === to) return [];
    if (!Object.hasOwn(this.belongsTo, from) || !Object.hasOwn(this.belongsTo, to)) return null;

    const visited = new Set([from]);
    const queue: Array<{ table: string; path: RelationStep[] }> = [{ table: from, path: [] }];

    while (queue.length > 0) {
      const current = queue.shift()!;

      for (const edge of this.adjacent(current.table)) {
        const forward = edge.from === current.table;
        const next = forward ? edge.to : edge.from;
        if (visited.has(next)) continue;

        const path = [...current.path, { edge, reverse: !forward }];
        if (next === to) return path;

        visited.add(next);
        queue.push({ table: next, path });
      }
    }

    return null;
  }

  private adjacent(table: string): RelationEdge[] {
    return [...(this.belongsTo[table] ?? []), ...(this.hasMany[table] ?? [])];
  }

  private static collectEdges(schema: SchemaBody): RelationEdge[] {
    const edges: RelationEdge[] = [];

    for (const table of schema.tables) {
      for (const foreignKey of table.foreignKeys) {
        edges.push({
          from: table.name,
          columns: [...foreignKey.columns],
          to: foreignKey.table,
          toColumns: [...foreignKey.toColumns],
        });
      }
    }

    return edges.sort((a, b) => RelationGraph.compare(a, b));
  }

  private static compare(a: RelationEdge, b: RelationEdge): number {
    return (
      a.from.localeCompare(b.from) ||
      a.columns.join("\u0000").localeCompare(b.columns.join("\u0000")) ||
      a.to.localeCompare(b.to) ||
      a.toColumns.join("\u0000").localeCompare(b.toColumns.join("\u0000"))
    );
  }
}
