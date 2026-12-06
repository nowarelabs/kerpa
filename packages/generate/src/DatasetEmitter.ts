// Server read models and their browser loader.
//
// A dataset descriptor is declarative: which tables, which columns, which
// static filters, and which column carries the scope. The emitter turns it into
// a typed server loader and a created-once browser loader. The application
// still chooses the projection; the framework owns the assembly and the scope
// filter.

import { Naming } from "./Naming.js";
import { Paths } from "./Paths.js";
import { Emitter } from "./Emitter.js";
import type {
  DatasetDescriptor,
  DatasetSourceConfig,
  GeneratedFile,
  ResolvedConfig,
} from "./types.js";

export class DatasetEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly datasets: readonly DatasetDescriptor[] = config.datasets,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    return this.datasets.flatMap((dataset) => this.files(dataset));
  }

  private files(dataset: DatasetDescriptor): GeneratedFile[] {
    const stem = Naming.snake(dataset.name);
    const serverFile = Paths.join(this.config.layout.datasetsDir, `${stem}.generated.ts`);
    const clientFile = Paths.join(this.config.layout.datasetsDir, `${stem}.client.ts`);
    const prefix = Naming.pascal(dataset.name);
    const getter = dataset.getter ?? Naming.apiGetter(dataset.name);

    const sources = dataset.sources
      .map(
        (source) => `  {
    key: ${JSON.stringify(source.key)},
    table: ${JSON.stringify(source.table)},${columns(source)}${where(source)}${scope(source)}${order(source)}${limit(source)}${single(source)}
  },`,
      )
      .join("\n");

    const server = `${this.banner(`Server read model for ${dataset.name}.`)}import {
  DatasetLoader,
  type DatasetDefinition,
  type DatasetDocument,
  type Database,
  type Result,
} from "${this.config.backendImport}";
${this.rowImports(serverFile, dataset)}
export const ${Naming.apiGetter(dataset.name)}Definition: DatasetDefinition = {
  name: ${JSON.stringify(dataset.name)},${dataset.scopeColumn === undefined ? "" : `\n  scopeColumn: ${JSON.stringify(dataset.scopeColumn)},`}
  sources: [
${sources}
  ],
};

${this.documentType(dataset, prefix)}

/** Load the ${dataset.name} document for one scope. */
export function load${prefix}(
  db: Database,
  scope: string | null,
): Promise<Result<${prefix}Document>> {
  return new DatasetLoader(db).load(
    ${Naming.apiGetter(dataset.name)}Definition,
    scope,
  ) as Promise<Result<${prefix}Document>>;
}
`;

    const client = `// The ${dataset.name} browser loader. Created once; edit it when the screen
// needs a different empty document or a custom transport.
import { ScopedDataset } from "@kerpa/dataset";

import type { ${prefix}Document } from "./${stem}.generated.ts";

export type ${prefix}Load = (scope: string, signal: AbortSignal) => Promise<${prefix}Document | null>;

/** Build the scoped dataset a screen reads synchronously. */
export function create${prefix}Dataset(
  scope: () => string,
  load?: ${prefix}Load,
): ScopedDataset<${prefix}Document> {
  return new ScopedDataset<${prefix}Document>({
    scope,
    key: ${JSON.stringify(dataset.scopeColumn ?? "scopeId")},
    empty: (scopeId) => ({ scopeId${dataset.sources.map((source) => `, ${source.key}: ${source.single ? "null" : "[]"}`).join("")} }) as ${prefix}Document,
    load,
  });
}

export const ${getter} = create${prefix}Dataset;
`;

    return [
      { path: serverFile, content: server },
      { path: clientFile, content: client, mode: "create" },
    ];
  }

  private rowImports(file: string, dataset: DatasetDescriptor): string {
    const lines = dataset.sources.map((source) => {
      const prefix = Naming.pascal(source.table);
      return `import type { ${prefix}Row } from "${Paths.relativeSpecifier(
        file,
        Paths.join(this.config.layout.servicesDir, source.table, "table.ts"),
      )}";`;
    });
    return lines.length === 0 ? "" : `\n${lines.join("\n")}`;
  }

  private documentType(dataset: DatasetDescriptor, prefix: string): string {
    const fields = dataset.sources
      .map((source) => {
        const row = `${Naming.pascal(source.table)}Row`;
        return `  ${Naming.quoteKey(source.key)}: ${source.single ? `${row} | null` : `${row}[]`};`;
      })
      .join("\n");

    return `export interface ${prefix}Document extends DatasetDocument {
${fields}
}`;
  }
}

function columns(source: DatasetSourceConfig): string {
  if (source.columns === undefined || source.columns.length === 0) return "";
  return `\n    columns: [${source.columns.map((column) => JSON.stringify(column)).join(", ")}],`;
}

function where(source: DatasetSourceConfig): string {
  if (source.where === undefined) return "";
  const entries = Object.entries(source.where).map(
    ([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`,
  );
  return `\n    where: { ${entries.join(", ")} },`;
}

function scope(source: DatasetSourceConfig): string {
  return source.scopeColumn === undefined
    ? ""
    : `\n    scopeColumn: ${JSON.stringify(source.scopeColumn)},`;
}

function order(source: DatasetSourceConfig): string {
  if (source.orderBy === undefined) return "";
  return `\n    orderBy: ${JSON.stringify(source.orderBy)}, direction: ${JSON.stringify(source.direction ?? "asc")},`;
}

function limit(source: DatasetSourceConfig): string {
  return source.limit === undefined ? "" : `\n    limit: ${source.limit},`;
}

function single(source: DatasetSourceConfig): string {
  return source.single === true ? "\n    single: true," : "";
}
