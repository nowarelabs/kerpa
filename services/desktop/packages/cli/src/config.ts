// The project's own configuration, as the project wrote it.
//
// `vite.config.ts` is where a Kerpa project states how it wants to be built and
// checked, including the `fmt` and `lint` blocks Vite+ reads. Loading it here,
// through Vite, keeps that one file the source of truth instead of asking the
// project to write the same settings twice.

import type { ProjectContext } from "./context.js";

/** The `lint` block of `vite.config.ts`. */
export interface LintBlock {
  /** Plugins to run, named the way Vite+ names them. */
  jsPlugins?: Array<string | { name?: string; specifier: string }>;
  rules?: Record<string, unknown>;
  options?: Record<string, unknown>;
  [name: string]: unknown;
}

export interface ViteConfig {
  lint?: LintBlock;
  fmt?: Record<string, unknown>;
  [name: string]: unknown;
}

/** The project's Vite config, or an empty one when it has none. */
export async function loadViteConfig(context: ProjectContext): Promise<ViteConfig> {
  if (!context.has("vite.config.ts")) return {};

  const { loadConfigFromFile } = await import("vite-plus");
  const loaded = await loadConfigFromFile(
    { command: "build", mode: process.env.NODE_ENV ?? "production" },
    context.path("vite.config.ts"),
    context.root,
  );

  return (loaded?.config ?? {}) as ViteConfig;
}
