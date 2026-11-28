import type { SqlDiagnostic } from "@kerpa/sql-mapper";
import { consola } from "consola";

import type { ProjectContext } from "./context.js";
import type { KerpaConfig } from "./project-config.js";

export async function discoverSql(context: ProjectContext, config: KerpaConfig) {
  const { Queries } = await import("@kerpa/sql-mapper");
  return Queries.discover({ root: context.root, ...sqlOptions(config) });
}

export function sqlOptions(config: KerpaConfig) {
  return {
    sql: sqlSources(config),
    schemaFile: config.schema?.json,
    database: config.schema?.database,
  };
}

export function sqlSources(config: KerpaConfig): string[] | undefined {
  if (config.schema?.sql !== undefined) return config.schema.sql;
  return config.db?.migrations ? [config.db.migrations] : undefined;
}

export function checkSqlDiagnostics(
  context: ProjectContext,
  diagnostics: readonly SqlDiagnostic[],
): void {
  let errors = 0;
  for (const item of diagnostics) {
    const file = item.file.startsWith(context.root)
      ? item.file.slice(context.root.length + 1)
      : item.file;
    const message = `${file}:${item.line}:${item.column} [${item.code}] ${item.messageText}`;
    if (item.severity === "warning") consola.warn(message);
    else {
      errors += 1;
      consola.error(message);
    }
  }
  if (errors > 0) throw new Error(`${errors} SQL ${errors === 1 ? "problem" : "problems"}.`);
}
