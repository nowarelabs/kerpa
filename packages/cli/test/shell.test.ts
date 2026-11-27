import { describe, expect, it } from "vite-plus/test";

import { defineConfig } from "../src/project-config.js";
import { CapnpGenerator } from "../src/shell/capnp-generator.js";
import { resolveShellServerImport, resolveShellWorkerPath } from "../src/shell/resolve.js";
import { ShellWorkerGenerator } from "../src/shell/worker-generator.js";
import { ProjectContext } from "../src/context.js";

describe("ShellWorkerGenerator", () => {
  it("generates routes, healthz, config.json, cache and security headers", () => {
    const config = defineConfig({
      shell: {
        healthPath: "/healthz",
        cacheControl: "no-store",
        bindings: [
          {
            name: "BACKEND_URL",
            type: "text",
            value: "ws://localhost:5173/api",
            exposeToClient: true,
          },
          { name: "INTERNAL_SECRET", type: "text", value: "secret", exposeToClient: false },
        ],
        assets: [{ path: "/robots.txt", file: "public/robots.txt", contentType: "text/plain" }],
      },
    });

    const source = ShellWorkerGenerator.generate({
      projectName: "demo-app",
      config,
      hasClient: true,
      hasHtml: true,
      hasCss: true,
    });

    expect(source).toContain('import clientJs from "client.js";');
    expect(source).toContain('import indexHtml from "index.html";');
    expect(source).toContain('import tailwindCss from "tailwind.css";');
    expect(source).toContain('if (url.pathname === "/healthz")');
    expect(source).toContain('if (url.pathname === "/config.json")');
    expect(source).toContain('"backendUrl": env["BACKEND_URL"]');
    expect(source).not.toContain("internalSecret");
    expect(source).toContain("x-content-type-options");
    expect(source).toContain("x-frame-options");
    expect(source).toContain('if (url.pathname === "/robots.txt")');
  });

  it("wraps a custom server without replacing its entry", () => {
    const config = defineConfig({
      server: { entry: "src/server.ts" },
      shell: { bindings: [{ name: "API_URL", value: "http://localhost" }] },
    });
    const source = ShellWorkerGenerator.generate({
      projectName: "demo-app",
      config,
      hasClient: false,
      hasHtml: false,
      hasCss: false,
      serverEntryImport: "./server.js",
    });

    expect(source).toContain('import server from "./server.js";');
    expect(source).toContain('export * from "./server.js";');
    expect(source).toContain("const env = (args as unknown[])[1] as Env;");
    expect(source).toContain("return Reflect.apply(server.fetch, server, args)");
    expect(source).toContain('"API_URL": string;');
  });
});

describe("CapnpGenerator", () => {
  it("generates workerd.capnp with declared bindings and dev overrides", () => {
    const config = defineConfig({
      shell: {
        port: 4100,
        compatibilityDate: "2026-02-01",
        bindings: [{ name: "BACKEND_URL", type: "text", value: "ws://prod.example/api" }],
      },
    });

    const capnp = CapnpGenerator.generate({
      projectName: "@kerpa/demo-app",
      config,
      hasClient: true,
      hasHtml: true,
      hasCss: false,
      bindingOverrides: { BACKEND_URL: "ws://127.0.0.1:5173/api" },
    });

    expect(capnp).toContain('address = "*:4100"');
    expect(capnp).toContain('compatibilityDate = "2026-02-01"');
    expect(capnp).toContain('(name = "client.js", text = embed "build/client.js")');
    expect(capnp).toContain('(name = "index.html", text = embed "build/index.html")');
    expect(capnp).not.toContain("tailwind.css");
    expect(capnp).toContain('(name = "BACKEND_URL", text = "ws://127.0.0.1:5173/api")');
  });

  it("declares Durable Object namespaces and bindings", () => {
    const config = defineConfig({
      shell: {
        cells: [{ className: "SyncCell", bindingName: "SYNC_CELL" }],
      },
    });
    const capnp = CapnpGenerator.generate({
      projectName: "demo-app",
      config,
      hasClient: false,
      hasHtml: false,
      hasCss: false,
    });

    expect(capnp).toContain('(className = "SyncCell")');
    expect(capnp).toContain(
      '(name = "SYNC_CELL", durableObjectNamespace = (className = "SyncCell"))',
    );
  });
});

describe("shell paths", () => {
  it("keeps the generated worker separate from the server entry", () => {
    const root = process.cwd();
    const context = ProjectContext.load(root);
    const config = defineConfig({ server: { entry: "src/server.ts" } });
    const parts = {
      hasClient: false,
      hasHtml: false,
      hasCss: false,
      hasDocs: false,
      hasServer: true,
      htmlFile: "src/index.html",
      cssOutput: "build/tailwind.css",
      docsConfig: "typedoc.json",
      healthPath: "/healthz",
      port: "3000",
      serverEntry: "src/server.ts",
    };

    expect(resolveShellWorkerPath(context, config, parts)).toBe("src/server/index.generated.ts");
    expect(resolveShellServerImport("src/server/index.generated.ts", "src/server.ts")).toBe(
      "../server.js",
    );
  });
});
