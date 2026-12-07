// Pure generator for the static asset workerd worker.
//
// Emits a self-contained worker serving `/`, `/client.js`, `/tailwind.css`,
// `/config.json`, `/healthz`, and any declared static assets, with configurable
// cache-control and security headers.
//
// The output is already formatted the way `kerpa fmt` would write it. Shell
// generation is part of `kerpa build`, and `kerpa verify` compares the bytes on
// disk with this generator, so formatting generated files must not create a
// false stale result.

import { camelCase } from "scule";

import type { BindingConfig, KerpaConfig } from "../project-config.js";

export interface ShellWorkerOptions {
  projectName: string;
  config: KerpaConfig;
  hasClient: boolean;
  hasHtml: boolean;
  hasCss: boolean;
  /** Relative import for an application worker that handles non-shell routes. */
  serverEntryImport?: string;
}

const DEFAULT_SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "cross-origin-opener-policy": "same-origin",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

export class ShellWorkerGenerator {
  static generate(options: ShellWorkerOptions): string {
    const { projectName, config, hasClient, hasHtml, hasCss, serverEntryImport } = options;
    const shell = config.shell ?? {};
    const healthPath = shell.healthPath ?? "/healthz";
    const configPath = shell.configPath ?? "/config.json";
    const cacheControl = shell.cacheControl ?? "no-store";
    const bindings = shell.bindings ?? [];
    const cells = shell.cells ?? [];
    const assets = shell.assets ?? [];

    const imports: string[] = [];
    if (serverEntryImport) imports.push(`import server from ${JSON.stringify(serverEntryImport)};`);
    if (hasClient) imports.push('import clientJs from "client.js";');
    if (hasHtml) imports.push('import indexHtml from "index.html";');
    if (hasCss) imports.push('import tailwindCss from "tailwind.css";');

    const assetEntries = assets.map((asset, index) => {
      const varName = `asset_${index}`;
      const moduleName = assetModuleName(asset.path);
      imports.push(`import ${varName} from ${JSON.stringify(moduleName)};`);
      return { ...asset, varName, moduleName };
    });

    const securityHeaders = resolveSecurityHeaders(shell.securityHeaders);

    const envLines = [
      ...bindings.map((binding) => {
        const tsType =
          binding.type === "json" || binding.type === "service" ? "unknown" : "string";
        return `  ${propertyKey(binding.name)}: ${tsType};`;
      }),
      ...(shell.secrets ?? []).map((name) => `  ${propertyKey(name)}: string;`),
      ...cells.map((cell) => `  ${propertyKey(cell.bindingName ?? cell.className)}: unknown;`),
    ];

    const exposedBindings = bindings.filter((binding) => binding.exposeToClient);
    const configPayloadLines = exposedBindings.map((binding) => {
      const key = binding.clientKey ?? camelCase(binding.name.toLowerCase());
      return `          ${propertyKey(key)}: env[${JSON.stringify(binding.name)}],`;
    });
    const configPayload =
      configPayloadLines.length === 0 ? "{}" : `{\n${configPayloadLines.join("\n")}\n        }`;

    const routes: string[] = [];

    routes.push(
      `    if (url.pathname === ${JSON.stringify(healthPath)}) {`,
      `      return Response.json(`,
      `        { ok: true, service: ${JSON.stringify(projectName)} },`,
      `        { headers: { "cache-control": "no-store", ...SECURITY_HEADERS } },`,
      `      );`,
      `    }`,
    );

    routes.push(
      `    if (url.pathname === ${JSON.stringify(configPath)}) {`,
      `      return Response.json(`,
      `        ${configPayload},`,
      `        { headers: { "cache-control": "no-store", ...SECURITY_HEADERS } },`,
      `      );`,
      `    }`,
    );

    if (hasClient) {
      const clientRoute = `/${config.client?.fileName ?? "client.js"}`;
      routes.push(
        `    if (url.pathname === ${JSON.stringify(clientRoute)}) {`,
        `      return new Response(clientJs, {`,
        `        headers: {`,
        `          "content-type": "text/javascript; charset=utf-8",`,
        `          "cache-control": CACHE_CONTROL,`,
        `          ...SECURITY_HEADERS,`,
        `        },`,
        `      });`,
        `    }`,
      );
    }

    if (hasCss) {
      routes.push(
        `    if (url.pathname === "/tailwind.css") {`,
        `      return new Response(tailwindCss, {`,
        `        headers: {`,
        `          "content-type": "text/css; charset=utf-8",`,
        `          "cache-control": CACHE_CONTROL,`,
        `          ...SECURITY_HEADERS,`,
        `        },`,
        `      });`,
        `    }`,
      );
    }

    for (const asset of assetEntries) {
      const cc = asset.cacheControl ? JSON.stringify(asset.cacheControl) : "CACHE_CONTROL";
      routes.push(
        `    if (url.pathname === ${JSON.stringify(asset.path)}) {`,
        `      return new Response(${asset.varName}, {`,
        `        headers: {`,
        `          "content-type": ${JSON.stringify(asset.contentType)},`,
        `          "cache-control": ${cc},`,
        `          ...SECURITY_HEADERS,`,
        `        },`,
        `      });`,
        `    }`,
      );
    }

    if (hasHtml) {
      routes.push(
        `    if (url.pathname === "/") {`,
        `      return new Response(indexHtml, {`,
        `        headers: {`,
        `          "content-type": "text/html; charset=utf-8",`,
        `          "cache-control": CACHE_CONTROL,`,
        `          ...SECURITY_HEADERS,`,
        `        },`,
        `      });`,
        `    }`,
      );
    }

    const securityHeaderLines = Object.entries(securityHeaders).map(
      ([name, value]) => `  ${JSON.stringify(name)}: ${JSON.stringify(value)},`,
    );
    const securityHeaderBlock =
      securityHeaderLines.length === 0
        ? "const SECURITY_HEADERS: Record<string, string> = {};"
        : `const SECURITY_HEADERS: Record<string, string> = {\n${securityHeaderLines.join("\n")}\n};`;

    return [
      "// Generated by @kerpa/cli. Do not edit.",
      ...(imports.length > 0 ? ["", ...imports] : []),
      ...(serverEntryImport ? [`export * from ${JSON.stringify(serverEntryImport)};`] : []),
      "",
      "export interface Env {",
      ...(envLines.length > 0 ? envLines : ["  [key: string]: unknown;"]),
      "}",
      "",
      `const CACHE_CONTROL = ${JSON.stringify(cacheControl)};`,
      securityHeaderBlock,
      "",
      "export default {",
      ...(serverEntryImport
        ? [
            `  fetch(...args: Parameters<typeof server.fetch>) {`,
            "    const [request] = args;",
            ...(configPayloadLines.length > 0
              ? ["    const env = (args as unknown[])[1] as Env;"]
              : []),
          ]
        : [
            configPayloadLines.length > 0
              ? "  fetch(request: Request, env: Env) {"
              : "  fetch(request: Request, _env: Env) {",
          ]),
      "    const url = new URL(request.url);",
      "",
      ...routes,
      "",
      ...(serverEntryImport
        ? ["    return Reflect.apply(server.fetch, server, args) as Response | Promise<Response>;"]
        : ['    return new Response("Not found", { status: 404, headers: SECURITY_HEADERS });']),
      "  },",
      "};",
      "",
    ].join("\n");
  }

  /** External module specifiers that Vite must leave external for workerd. */
  static externalModules(
    options: Pick<ShellWorkerOptions, "config" | "hasClient" | "hasHtml" | "hasCss">,
  ): string[] {
    const modules = ["cloudflare:workers"];
    if (options.hasClient) modules.push("client.js");
    if (options.hasHtml) modules.push("index.html");
    if (options.hasCss) modules.push("tailwind.css");
    for (const asset of options.config.shell?.assets ?? []) {
      modules.push(assetModuleName(asset.path));
    }
    return modules;
  }
}

export function assetModuleName(assetPath: string): string {
  return `asset:${assetPath.replace(/^\/+/, "")}`;
}

/** A TypeScript property name, unquoted when it is a simple identifier. */
function propertyKey(name: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);
}

function resolveSecurityHeaders(
  setting: boolean | Record<string, string> | undefined,
): Record<string, string> {
  if (setting === false) return {};
  if (typeof setting === "object") {
    return { ...DEFAULT_SECURITY_HEADERS, ...setting };
  }
  return { ...DEFAULT_SECURITY_HEADERS };
}

export function bindingClientKey(binding: BindingConfig): string {
  return binding.clientKey ?? camelCase(binding.name.toLowerCase());
}
