// Bundling with Vite, without the Vite+ CLI in the middle.

import type { ProjectContext } from "./context.js";

/** Bundle one project config with Vite, in this process. */
export async function bundle(context: ProjectContext, configFile: string): Promise<void> {
  const { build } = await import("vite-plus");
  await build({ root: context.root, configFile: context.path(configFile) });
}
