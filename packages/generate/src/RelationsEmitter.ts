// The foreign-key graph, resolved into belongs-to and has-many edges.
//
// The generated module is a literal snapshot: a runtime that needs relations
// does not have to import `@kerpa/schema` or walk the canonical schema.

import { RelationGraph } from "@kerpa/schema";

import { Emitter } from "./Emitter.js";
import type { GeneratedFile } from "./types.js";

export class RelationsEmitter extends Emitter {
  emit(): GeneratedFile[] {
    const graph = new RelationGraph(this.config.schema);
    const groups = this.config.schema.tables.map((table) => {
      const belongsTo = graph.belongsTo[table.name] ?? [];
      const hasMany = graph.hasMany[table.name] ?? [];
      return [
        table.name,
        `{\n    belongsTo: ${this.literalEdges(belongsTo)},\n    hasMany: ${this.literalEdges(hasMany)},\n  }`,
      ] as [string, string];
    });

    const content = `${this.banner("The foreign-key graph, resolved into belongs-to and has-many edges.")}export interface RelationEdge {
  from: string;
  columns: string[];
  to: string;
  toColumns: string[];
}

export const relationEdges: RelationEdge[] = ${this.literalEdges(graph.edges)};

export interface RelationGroup {
  belongsTo: RelationEdge[];
  hasMany: RelationEdge[];
}

export const relations: Record<string, RelationGroup> = ${this.record(groups, 0)};
`;

    return [{ path: this.config.layout.relationsFile, content }];
  }
}
