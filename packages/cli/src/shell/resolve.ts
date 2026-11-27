// Resolves what parts of a Kerpa project are present from `kerpa.config.ts`
// and conventional files on disk, without assuming any specific app layout.

import { dirname, relative } from "node:path";

import type { ProjectContext } from "../context.js";
import type { KerpaConfig } from "../project-config.js";

export interface ResolvedProjectParts {
  hasClient: boolean;
  hasHtml: boolean;
  hasCss: boolean;
  hasDocs: boolean;
  hasServer: boolean;
  clientEntry?: string;
  htmlFile: string;
  templatesDir?: string;
  cssInput?: string;
  cssOutput: string;
  serverEntry?: string;
  docsConfig: string;
  healthPath: string;
  port: string;
}

export function resolveProjectParts(
  context: ProjectContext,
  config: KerpaConfig,
): ResolvedProjectParts {
  const htmlFile = config.client?.html ?? "src/index.html";
  const hasHtml = context.has(htmlFile);

  const clientEntry =
    config.client?.entry ??
    (context.has("src/client.ts")
      ? "src/client.ts"
      : context.has("src/app/client.ts")
        ? "src/app/client.ts"
        : undefined);
  const hasClient =
    Boolean(clientEntry && context.has(clientEntry)) || context.has("vite.config.ts");

  const cssInput =
    config.css?.input ??
    (context.has("src/styles/tailwind.css")
      ? "src/styles/tailwind.css"
      : context.has("src/tailwind.css")
        ? "src/tailwind.css"
        : context.has("src/styles.css")
          ? "src/styles.css"
          : undefined);
  const hasCss = Boolean(cssInput && context.has(cssInput));
  const cssOutput = config.css?.output ?? "build/tailwind.css";

  const docsConfig = config.docs?.config ?? "typedoc.json";
  const hasDocs = config.docs?.enabled !== false && context.has(docsConfig);

  const serverEntry =
    config.server?.entry ??
    (context.has("src/server.ts")
      ? "src/server.ts"
      : context.has("src/server/index.ts")
        ? "src/server/index.ts"
        : undefined);
  const hasServer =
    Boolean(serverEntry && context.has(serverEntry)) ||
    context.has("vite.server.config.ts") ||
    config.shell !== undefined;

  const templatesDir =
    config.client?.templatesDir ??
    (context.has("src/templates")
      ? "src/templates"
      : context.has("src/app/lib/templates")
        ? "src/app/lib/templates"
        : undefined);

  const healthPath = config.shell?.healthPath ?? "/healthz";
  const port = String(config.shell?.port ?? 3000);

  return {
    hasClient,
    hasHtml,
    hasCss,
    hasDocs,
    hasServer,
    clientEntry,
    htmlFile,
    templatesDir,
    cssInput,
    cssOutput,
    serverEntry,
    docsConfig,
    healthPath,
    port,
  };
}

export function resolveShellWorkerPath(
  context: ProjectContext,
  config: KerpaConfig,
  parts: ResolvedProjectParts,
): string {
  const out = config.shell?.out ?? "src/server/index.generated.ts";
  if (parts.serverEntry && context.path(out) === context.path(parts.serverEntry)) {
    throw new Error("shell.out must be different from server.entry.");
  }
  return out;
}

export function resolveShellServerImport(
  workerPath: string,
  serverEntry?: string,
): string | undefined {
  if (!serverEntry) return undefined;

  let specifier = relative(dirname(workerPath), serverEntry).replaceAll("\\", "/");
  specifier = specifier.replace(/\.(?:[cm]?[jt]sx?)$/, ".js");
  return specifier.startsWith(".") ? specifier : `./${specifier}`;
}
