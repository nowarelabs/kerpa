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
    migrationsDir: migrationDirectory(config),
    schemaFile: config.schema?.json,
  };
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

export function migrationDirectory(config: KerpaConfig): string | undefined {
  if (config.db?.migrations) return config.db.migrations;
  return config.schema?.sql?.length === 1 ? config.schema.sql[0] : undefined;
}
