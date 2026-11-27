// Resolves what parts of a Kerpa project are present from `kerpa.config.ts`
// and conventional files on disk, without assuming any specific app layout.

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

export function resolveProjectParts(context: ProjectContext, config: KerpaConfig): ResolvedProjectParts {
  const htmlFile = config.client?.html ?? "src/index.html";
  const hasHtml = context.has(htmlFile);

  const clientEntry = config.client?.entry ?? (context.has("src/app/client.ts") ? "src/app/client.ts" : undefined);
  const hasClient = Boolean(clientEntry && context.has(clientEntry)) || context.has("vite.config.ts");

  const cssInput = config.css?.input ?? (context.has("src/styles/tailwind.css") ? "src/styles/tailwind.css" : undefined);
  const hasCss = Boolean(cssInput && context.has(cssInput));
  const cssOutput = config.css?.output ?? "build/tailwind.css";

  const docsConfig = config.docs?.config ?? "typedoc.json";
  const hasDocs = config.docs?.enabled !== false && context.has(docsConfig);

  const serverEntry =
    config.server?.entry ?? (context.has("src/server/index.ts") ? "src/server/index.ts" : undefined);
  const hasServer =
    Boolean(serverEntry && context.has(serverEntry)) ||
    context.has("vite.server.config.ts") ||
    config.shell !== undefined;

  const templatesDir =
    config.client?.templatesDir ??
    (context.has("src/app/lib/templates")
      ? "src/app/lib/templates"
      : context.has("src/templates")
        ? "src/templates"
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
