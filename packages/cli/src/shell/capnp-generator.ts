// Pure generator for `workerd.capnp` from `kerpa.config.ts`.
//
// Emits the Cap'n Proto worker configuration with declared modules, socket
// port, compatibility date, and bindings (supporting runtime overrides for dev).

import { camelCase } from "scule";

import type { KerpaConfig } from "../project-config.js";
import { assetModuleName } from "./worker-generator.js";

export interface CapnpGeneratorOptions {
  projectName: string;
  config: KerpaConfig;
  hasClient: boolean;
  hasHtml: boolean;
  hasCss: boolean;
  /** Optional binding value overrides (used by `kerpa dev` to inject companion URLs). */
  bindingOverrides?: Record<string, string>;
}

export class CapnpGenerator {
  static generate(options: CapnpGeneratorOptions): string {
    const { projectName, config, hasClient, hasHtml, hasCss, bindingOverrides } = options;
    const shell = config.shell ?? {};
    const cells = shell.cells ?? [];
    const externalServices = shell.services ?? [];
    const disks = shell.disks ?? [];
    const networkServices = [...(shell.networkServices ?? [])];
    if (typeof shell.outbound === "object") {
      networkServices.unshift({ name: "outbound", ...shell.outbound });
    }
    const port = shell.port ?? 3000;
    const compatDate = shell.compatibilityDate ?? "2026-01-20";
    const baseName = camelCase(projectName.replace(/^@[^/]+\//, "").replace(/[^a-zA-Z0-9]+/g, "-"));
    const configName = baseName || "app";
    const workerName = `${configName}Worker`;

    const serverOutDir = config.server?.outDir ?? "build";
    const serverFile = config.server?.fileName ?? "server.js";
    const clientOutDir = config.client?.outDir ?? "build";
    const clientFile = config.client?.fileName ?? "client.js";
    const htmlFile = config.client?.html ?? "src/index.html";
    const htmlOut = `${clientOutDir.replace(/\/+$/, "")}/${htmlFile.split("/").pop() ?? "index.html"}`;
    const cssOut = config.css?.output ?? "build/tailwind.css";

    const modules: string[] = [
      `    (name = "server", esModule = embed "${serverOutDir}/${serverFile}")`,
    ];
    if (hasClient) {
      modules.push(`    (name = "client.js", text = embed "${clientOutDir}/${clientFile}")`);
    }
    if (hasHtml) {
      modules.push(`    (name = "index.html", text = embed ${JSON.stringify(htmlOut)})`);
    }
    if (hasCss) {
      modules.push(`    (name = "tailwind.css", text = embed "${cssOut}")`);
    }
    for (const asset of shell.assets ?? []) {
      modules.push(
        `    (name = ${JSON.stringify(assetModuleName(asset.path))}, text = embed ${JSON.stringify(asset.file)})`,
      );
    }

    const bindings: string[] = [];
    for (const binding of shell.bindings ?? []) {
      const value = bindingOverrides?.[binding.name] ?? binding.value ?? "";
      switch (binding.type) {
        case "json":
          bindings.push(
            `    (name = ${JSON.stringify(binding.name)}, json = ${JSON.stringify(value)})`,
          );
          break;
        case "service":
          bindings.push(
            `    (name = ${JSON.stringify(binding.name)}, service = ${JSON.stringify(value)})`,
          );
          break;
        case "secret":
          bindings.push(
            `    (name = ${JSON.stringify(binding.name)}, fromEnvironment = ${JSON.stringify(value || binding.name)})`,
          );
          break;
        default:
          bindings.push(
            `    (name = ${JSON.stringify(binding.name)}, text = ${JSON.stringify(value)})`,
          );
      }
    }
    for (const name of shell.secrets ?? []) {
      bindings.push(`    (name = ${JSON.stringify(name)}, fromEnvironment = ${JSON.stringify(name)})`);
    }
    for (const cell of cells) {
      bindings.push(
        `    (name = ${JSON.stringify(cell.bindingName ?? cell.className)}, durableObjectNamespace = (className = ${JSON.stringify(cell.className)}))`,
      );
    }

    const serviceEntries: string[] = [
      '    (name = "main", worker = .' + workerName + ")",
    ];
    for (const service of externalServices) {
      const http = service.http === false ? "" : ", http = ()";
      serviceEntries.push(
        `    (name = ${JSON.stringify(service.name)}, external = (address = ${JSON.stringify(service.address)}${http}))`,
      );
    }
    for (const disk of disks) {
      const parts = [disk.writable === false ? "writable = false" : "writable = true"];
      if (disk.path !== undefined) parts.push(`path = ${JSON.stringify(disk.path)}`);
      serviceEntries.push(
        `    (name = ${JSON.stringify(disk.name)}, disk = (${parts.join(", ")}))`,
      );
    }
    for (const network of networkServices) {
      const allow = (network.allow ?? ["public"]).map((item) => JSON.stringify(item)).join(", ");
      const deny =
        network.deny === undefined || network.deny.length === 0
          ? ""
          : `, deny = [${network.deny.map((item) => JSON.stringify(item)).join(", ")}]`;
      serviceEntries.push(
        `    (name = ${JSON.stringify(network.name ?? "outbound")}, network = (allow = [${allow}]${deny}))`,
      );
    }

    const lines = [
      `# Generated by @kerpa/cli for ${projectName}.`,
      "",
      'using Workerd = import "/workerd/workerd.capnp";',
      "",
      `const ${configName} :Workerd.Config = (`,
      "  services = [",
      serviceEntries.join(",\n"),
      "  ],",
      "",
      "  sockets = [",
      `    ( name = "http", address = "*:${port}", http = (), service = "main" )`,
      "  ]",
      ");",
      "",
      `const ${workerName} :Workerd.Worker = (`,
      "  modules = [",
      modules.join(",\n"),
      "  ],",
      `  compatibilityDate = ${JSON.stringify(compatDate)},`,
      ...(typeof shell.outbound === "string"
        ? [`  globalOutbound = ${JSON.stringify(shell.outbound)},`]
        : typeof shell.outbound === "object"
          ? [`  globalOutbound = "outbound",`]
          : []),
      ...(shell.durableObjectStorage === undefined
        ? []
        : [`  durableObjectStorage = (localDisk = ${JSON.stringify(shell.durableObjectStorage)}),`]),
      ...(cells.length > 0
        ? [
            "  durableObjectNamespaces = [",
            ...cells.map(
              (cell) =>
                `    (className = ${JSON.stringify(cell.className)}${cell.uniqueKey === undefined ? "" : `, uniqueKey = ${JSON.stringify(cell.uniqueKey)}`})`,
            ),
            "  ],",
          ]
        : []),
      ...(bindings.length > 0
        ? ["  bindings = [", bindings.join(",\n"), "  ]"]
        : ["  bindings = []"]),
      ");",
      "",
    ];

    return lines.join("\n");
  }
}
