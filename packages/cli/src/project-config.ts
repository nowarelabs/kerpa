// The project's Kerpa configuration.
//
// `kerpa.config.ts` is a TypeScript module, so it can carry functions (a table
// filter, a normaliser rule) as well as data. Loading it through Vite means the
// CLI does not need its own transpiler or a separate JSON schema.

import type { ProjectContext } from "./context.js";
import type { GenerateConfig, ProjectLayout } from "@kerpa/generate";

export interface SchemaSourceConfig {
  /** The committed canonical schema. Defaults to `src/db/schema.json`. */
  json?: string;
  /** Migration files or directories. Defaults to `src/db/migrations`. */
  sql?: string[];
  /** A SQLite database file to introspect. */
  database?: string;
}

export interface GenerateBlock extends Omit<GenerateConfig, "schema"> {
  layout?: Partial<ProjectLayout>;
}

export interface KerpaConfig {
  schema?: SchemaSourceConfig;
  generate?: GenerateBlock;
}

export async function loadKerpaConfig(context: ProjectContext): Promise<KerpaConfig> {
  if (!context.has("kerpa.config.ts")) return {};

  const { loadConfigFromFile } = await import("vite-plus");
  const loaded = await loadConfigFromFile(
    { command: "build", mode: process.env.NODE_ENV ?? "production" },
    context.path("kerpa.config.ts"),
    context.root,
  );

  return (loaded?.config ?? {}) as KerpaConfig;
}
