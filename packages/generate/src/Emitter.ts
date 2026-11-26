// The base every emitter extends.
//
// An emitter holds the resolved config and returns the files it proposes. It
// never touches the filesystem, so the same schema produces the same bytes in a
// test and in a project. The base carries only the pieces more than one emitter
// needs: the banner, literal formatting and the table's paths.

import type { RelationEdge } from "@kerpa/schema";

import { Banner } from "./Banner.js";
import { GenerateError } from "./GenerateError.js";
import { Naming } from "./Naming.js";
import { Paths } from "./Paths.js";
import type { TableShape } from "./TableShape.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";

export abstract class Emitter {
  constructor(protected readonly config: ResolvedConfig) {}

  abstract emit(): GeneratedFile[];

  protected banner(note: string): string {
    return Banner.of(this.config, note);
  }

  protected stringList(values: readonly string[]): string {
    return `[${values.map((value) => JSON.stringify(value)).join(", ")}]`;
  }

  protected record(entries: Array<[string, string]>, level = 1): string {
    if (entries.length === 0) return "{}";
    const inner = "  ".repeat(level + 1);
    const outer = "  ".repeat(level);
    return `{\n${entries
      .map(([key, value]) => `${inner}${Naming.quoteKey(key)}: ${value},`)
      .join("\n")}\n${outer}}`;
  }

  protected literalEdges(edges: readonly RelationEdge[]): string {
    if (edges.length === 0) return "[]";
    const body = edges
      .map(
        (edge) =>
          `    { from: ${JSON.stringify(edge.from)}, columns: ${this.stringList(edge.columns)}, to: ${JSON.stringify(edge.to)}, toColumns: ${this.stringList(edge.toColumns)} },`,
      )
      .join("\n");
    return `[\n${body}\n  ]`;
  }

  protected tableFile(shape: TableShape): string {
    return Paths.join(this.config.layout.servicesDir, shape.table.name, "table.ts");
  }

  protected serviceFile(shape: TableShape, file: string): string {
    return Paths.join(this.config.layout.servicesDir, shape.table.name, file);
  }

  protected rpcFile(shape: TableShape): string {
    return Paths.join(this.config.layout.rpcDir, `${shape.table.name}.ts`);
  }

  /** Two tables must not produce the same getter on one facade. */
  protected assertUniqueGetters(shapes: readonly TableShape[], surface: string): void {
    const seen = new Map<string, string>();
    for (const shape of shapes) {
      const existing = seen.get(shape.getter);
      if (existing !== undefined) {
        throw new GenerateError(
          "GETTER_COLLISION",
          `Tables ${existing} and ${shape.table.name} both produce the ${surface} getter "${shape.getter}".`,
        );
      }
      seen.set(shape.getter, shape.table.name);
    }
  }
}
