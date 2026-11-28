// Bundling with Vite, without the Vite+ CLI in the middle.

import type { SqlQueriesOptions } from "@kerpa/sql-mapper/vite";

import type { ProjectContext } from "./context.js";

/** Bundle one project config with Vite, in this process. */
export async function bundle(
  context: ProjectContext,
  configFile: string,
  sqlOptions: SqlQueriesOptions = {},
): Promise<void> {
  const { build } = await import("vite-plus");
  const { sqlQueries } = await import("@kerpa/sql-mapper/vite");
  await build({
    root: context.root,
    configFile: context.path(configFile),
    plugins: [sqlQueries({ ...sqlOptions, root: context.root })],
  });
}
