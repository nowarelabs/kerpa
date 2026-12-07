// The project's Kerpa configuration.
//
// `kerpa.config.ts` is a TypeScript module, so it can carry functions (a table
// filter, a normaliser rule, custom invariants) as well as data. Loading it
// through Vite means the CLI does not need its own transpiler or a separate
// JSON schema.

import type { DesktopConfig } from "@kerpa/desktop";
import type { GenerateConfig, ProjectLayout } from "@kerpa/generate";
import type { Invariant } from "@kerpa/testing";

import type { ProjectContext } from "./context.js";

export interface SchemaSourceConfig {
  /** The committed canonical schema. Defaults to `src/db/schema.json`. */
  json?: string;
  /** Migration files or directories. Defaults to `src/db/migrations`. */
  sql?: string[];
  /** A SQLite database file to introspect. */
  database?: string;
}

export interface DatabaseConfig {
  /** Local SQLite file. Defaults to `.kerpa/db.sqlite3`. */
  file?: string;
  /** Directory containing ordered `.sql` migrations. Defaults to `src/db/migrations`. */
  migrations?: string;
  /** Files or directories of seed SQL. Defaults to `src/db/seeds`. */
  seeds?: string[];
}

export interface GenerateBlock extends Omit<GenerateConfig, "schema"> {
  layout?: Partial<ProjectLayout>;
}

export interface ClientConfig {
  /** Browser entry file, e.g. `src/app/client.ts`. */
  entry?: string;
  /** HTML shell file, e.g. `src/index.html`. */
  html?: string;
  /** Directory containing `.template.html` files. */
  templatesDir?: string;
  /** Output directory. Defaults to `build`. */
  outDir?: string;
  /** Output bundle filename. Defaults to `client.js`. */
  fileName?: string;
}

export interface ServerConfig {
  /** Custom worker entry file. When omitted, Kerpa can generate the asset shell. */
  entry?: string;
  /** Output directory. Defaults to `build`. */
  outDir?: string;
  /** Output bundle filename. Defaults to `server.js`. */
  fileName?: string;
}

export interface CssConfig {
  /** Tailwind CSS input file, e.g. `src/styles/tailwind.css`. */
  input?: string;
  /** Output stylesheet path. Defaults to `build/tailwind.css`. */
  output?: string;
}

export interface DocsConfig {
  /** Build TypeDoc API pages when `typedoc.json` is present. Defaults to `true`. */
  enabled?: boolean;
  /** Path to `typedoc.json`. Defaults to `typedoc.json`. */
  config?: string;
  /** Output directory for docs. Defaults to `docs`. */
  out?: string;
}

export interface AssetRoute {
  /** Public URL path (e.g. `/favicon.ico` or `/robots.txt`). */
  path: string;
  /** File path relative to project root. */
  file: string;
  /** Response `content-type` header. */
  contentType: string;
  /** Optional override for `cache-control`. */
  cacheControl?: string;
}

export interface BindingConfig {
  /** Binding name in `workerd.capnp` and `Env` (e.g. `BACKEND_URL`). */
  name: string;
  /**
   * Binding kind. Defaults to `text`. `service` binds another entry in
   * `shell.services` (its name is `value`); `secret` reads an environment
   * variable of the same name.
   */
  type?: "text" | "json" | "service" | "secret";
  /** Default value for `workerd.capnp` when not overridden by `kerpa dev`. */
  value?: string;
  /** Expose this binding in `/config.json`. Defaults to `false`. */
  exposeToClient?: boolean;
  /** Property name inside `/config.json`. Defaults to camelCase of `name`. */
  clientKey?: string;
}

export interface ShellCellConfig {
  /** Durable Object class exported by the worker. */
  className: string;
  /** Binding name in `Env`. Defaults to `className`. */
  bindingName?: string;
  /**
   * Stable namespace key. Changing it after a store has run orphans the
   * Durable Object storage; leave it unset for a new project.
   */
  uniqueKey?: string;
}

/** An external HTTP/TCP service declared beside the Worker. */
export interface ShellExternalServiceConfig {
  name: string;
  /** For example `127.0.0.1:5174` or `unix:/run/kerpa.sock`. */
  address: string;
  /** Speak HTTP to the service. Defaults to true. */
  http?: boolean;
}

/** A writable or read-only directory exposed as a disk service. */
export interface ShellDiskConfig {
  name: string;
  /** Absolute path. Omit to let `workerd --directory-path` choose. */
  path?: string;
  /** Defaults to true. */
  writable?: boolean;
}

/** A service that grants outbound fetch reach. */
export interface ShellNetworkConfig {
  name?: string;
  /** Address classes to allow. Defaults to `["public"]`. */
  allow?: Array<"public" | "private" | "local">;
  /** Address classes to deny. */
  deny?: Array<"public" | "private" | "local">;
}

export interface ShellConfig {
  /** Health check endpoint path. Defaults to `/healthz`. */
  healthPath?: string;
  /** Runtime config JSON endpoint path. Defaults to `/config.json`. */
  configPath?: string;
  /** Default `cache-control` header for static shell routes. Defaults to `no-store`. */
  cacheControl?: string;
  /** Security headers applied to responses. Set `false` to disable or pass overrides. */
  securityHeaders?: boolean | Record<string, string>;
  /** Extra static assets embedded into the worker. */
  assets?: AssetRoute[];
  /** Worker bindings declared for `Env` and `workerd.capnp`. */
  bindings?: BindingConfig[];
  /** External services (a database process, an object-store gateway, …). */
  services?: ShellExternalServiceConfig[];
  /** Directory services, for archives and other on-disk state. */
  disks?: ShellDiskConfig[];
  /**
   * The service `globalOutbound` uses. Pass a name from `networkServices`, or
   * an inline policy, which is emitted as a service named `outbound`.
   */
  outbound?: string | ShellNetworkConfig;
  /** Additional network-policy services referenced by `outbound` or bindings. */
  networkServices?: ShellNetworkConfig[];
  /** Disk service that backs `durableObjectStorage`. */
  durableObjectStorage?: string;
  /** Environment variable names exposed to the Worker without a value. */
  secrets?: string[];
  /** Durable Object classes and bindings exported by the worker. */
  cells?: ShellCellConfig[];
  /** workerd compatibility date. Defaults to `2026-01-20`. */
  compatibilityDate?: string;
  /** Default HTTP port for `workerd.capnp` and `kerpa start`. Defaults to `3000`. */
  port?: number;
  /** Path to the generated worker file when `kerpa generate shell` is used. */
  out?: string;
}

export interface CompanionServiceConfig {
  /** Display name for logs (e.g. `db`, `backend`). */
  name: string;
  /** Command to spawn (e.g. `pnpm`, `go`, `workerd`). */
  command: string;
  /** Command arguments. */
  args?: string[];
  /** Working directory relative to project root. */
  cwd?: string;
  /** Port the companion listens on. */
  port?: number;
  /** Extra environment variables for the companion process. */
  env?: Record<string, string>;
  /** URL polled until `2xx` before starting downstream services. */
  healthUrl?: string;
  /** Binding / env var name to populate for the main app (e.g. `BACKEND_URL`). */
  urlEnvVar?: string;
  /** Value injected into `urlEnvVar`. Defaults to `http://127.0.0.1:<port>`. */
  urlValue?: string;
}

export interface DevConfig {
  /** Companion services started and supervised by `kerpa dev`. */
  services?: CompanionServiceConfig[];
  /** Watch templates and CSS and rebuild on change. Defaults to `true`. */
  watch?: boolean;
  /** HTTP reverse-proxy prefixes from the dev server to companion URLs (e.g. `{ "/api": "http://127.0.0.1:5173" }`). */
  proxy?: Record<string, string>;
}

export interface VerifyConfig {
  /** Template IDs permitted to have no incoming references (e.g. root app tags). */
  allowOrphans?: string[];
  /** Relative source files exempted from the `no-innerHTML` invariant. */
  allowInnerHtml?: string[];
  /** Project-declared custom invariants run by `kerpa verify` and `kerpa check`. */
  invariants?: Invariant[];
}

export interface KerpaConfig {
  db?: DatabaseConfig;
  schema?: SchemaSourceConfig;
  generate?: GenerateBlock;
  client?: ClientConfig;
  server?: ServerConfig;
  css?: CssConfig;
  docs?: DocsConfig;
  shell?: ShellConfig;
  desktop?: DesktopConfig;
  dev?: DevConfig;
  verify?: VerifyConfig;
}

/** Type-safe helper for authoring `kerpa.config.ts`. */
export function defineConfig(config: KerpaConfig): KerpaConfig {
  return config;
}

export async function loadKerpaConfig(
  context: ProjectContext,
  mode: "development" | "production" = process.env.NODE_ENV === "development"
    ? "development"
    : "production",
): Promise<KerpaConfig> {
  if (!context.has("kerpa.config.ts")) return {};

  const { loadConfigFromFile } = await import("vite-plus");
  const loaded = await loadConfigFromFile(
    { command: mode === "development" ? "serve" : "build", mode },
    context.path("kerpa.config.ts"),
    context.root,
  );

  return (loaded?.config ?? {}) as KerpaConfig;
}
