// Discovers typed `.sql` queries for the generator.
//
// The SQL mapper owns query inference; the generator only needs the stable
// name, cardinality and parameter list so it can emit a use case per query.
// Keeping discovery here means `kerpa generate` and `kerpa types` read the same
// files with the same schema context.

import { relative, sep } from "node:path";

import type { QueryDescriptor } from "@kerpa/generate";
import { Queries, queryTypeName } from "@kerpa/sql-mapper";

import type { ProjectContext } from "./context.js";
import type { KerpaConfig } from "./project-config.js";

export async function discoverQueries(
  context: ProjectContext,
  config: KerpaConfig,
): Promise<QueryDescriptor[]> {
  const queries = await Queries.discover({
    root: context.root,
    queriesDir: context.path(config.generate?.layout?.queriesDir ?? "src/db/queries"),
    migrationsDir: config.db?.migrations,
    schemaFile: config.schema?.json,
    sql: config.schema?.sql,
    database: config.schema?.database,
  });

  try {
    return queries.queries().map((query) => ({
      file: relative(context.root, query.fileName).split(sep).join("/"),
      typeName: query.typeName ?? queryTypeName(query.fileName, queries.queriesDir),
      cardinality: query.cardinality,
      params: [...query.paramNames],
    }));
  } finally {
    queries.close();
  }
}
