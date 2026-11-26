// The foreign-key graph.
//
// Tables are nodes and foreign keys are undirected edges. The graph keeps the
// declared direction of every edge, so a consumer can tell belongs-to from
// has-many and can express a join path in either direction.

import type { Schema } from "./types";

export interface RelationEdge {
  /** The table that owns the foreign key. */
  from: string;
  columns: string[];
  /** The table the key points at. */
  to: string;
  toColumns: string[];
}

export interface RelationGraph {
  /** Every edge, sorted by source, columns and target. */
  edges: RelationEdge[];
  /** table -> edges whose foreign key lives on that table. */
  belongsTo: Record<string, RelationEdge[]>;
  /** table -> edges that point at that table. */
  hasMany: Record<string, RelationEdge[]>;
}

export interface RelationStep {
  edge: RelationEdge;
  /** True when the step travels from the referenced table to the owner. */
  reverse: boolean;
}

/** Builds the graph. Tables without relations still get empty entry lists. */
export function buildRelationGraph(schema: Schema): RelationGraph {
  const edges = collectEdges(schema);
  const names = new Set(schema.tables.map((table) => table.name));
  for (const edge of edges) {
    names.add(edge.from);
    names.add(edge.to);
  }

  const belongsTo: Record<string, RelationEdge[]> = {};
  const hasMany: Record<string, RelationEdge[]> = {};
  for (const name of [...names].sort((a, b) => a.localeCompare(b))) {
    belongsTo[name] = [];
    hasMany[name] = [];
  }

  for (const edge of edges) {
    belongsTo[edge.from]?.push(edge);
    hasMany[edge.to]?.push(edge);
  }

  return { edges, belongsTo, hasMany };
}

/**
 * The shortest chain between two tables, or null when they are disconnected.
 *
 * A step records both the edge and whether it was traversed against the
 * declared direction, which is what a `has_many :through` query needs.
 */
export function findRelationPath(
  graph: RelationGraph,
  from: string,
  to: string,
): RelationStep[] | null {
  if (from === to) return [];
  if (!(from in graph.belongsTo) || !(to in graph.belongsTo)) return null;

  const visited = new Set([from]);
  const queue: Array<{ table: string; path: RelationStep[] }> = [
    { table: from, path: [] },
  ];

  while (queue.length > 0) {
    const current = queue.shift()!;

    for (const edge of adjacent(graph, current.table)) {
      const forward = edge.from === current.table;
      const next = forward ? edge.to : edge.from;
      if (visited.has(next)) continue;

      const step: RelationStep = { edge, reverse: !forward };
      const path = [...current.path, step];
      if (next === to) return path;

      visited.add(next);
      queue.push({ table: next, path });
    }
  }

  return null;
}

function adjacent(graph: RelationGraph, table: string): RelationEdge[] {
  return [...(graph.belongsTo[table] ?? []), ...(graph.hasMany[table] ?? [])];
}

function collectEdges(schema: Schema): RelationEdge[] {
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

  return edges.sort(
    (a, b) =>
      a.from.localeCompare(b.from) ||
      a.columns.join("\u0000").localeCompare(b.columns.join("\u0000")) ||
      a.to.localeCompare(b.to) ||
      a.toColumns.join("\u0000").localeCompare(b.toColumns.join("\u0000")),
  );
}
