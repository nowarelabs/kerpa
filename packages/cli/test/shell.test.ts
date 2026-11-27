import { describe, expect, it } from "vite-plus/test";

import { defineConfig } from "../src/project-config.js";
import { CapnpGenerator } from "../src/shell/capnp-generator.js";
import { ShellWorkerGenerator } from "../src/shell/worker-generator.js";

describe("ShellWorkerGenerator", () => {
  it("generates routes, healthz, config.json, cache and security headers", () => {
    const config = defineConfig({
      shell: {
        healthPath: "/healthz",
        cacheControl: "no-store",
        bindings: [
          { name: "BACKEND_URL", type: "text", value: "ws://localhost:5173/api", exposeToClient: true },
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
    expect(source).toContain('"backendUrl": env.BACKEND_URL');
    expect(source).not.toContain("internalSecret");
    expect(source).toContain("x-content-type-options");
    expect(source).toContain("x-frame-options");
    expect(source).toContain('if (url.pathname === "/robots.txt")');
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
    expect(capnp).toContain('(name = "index.html", text = embed "src/index.html")');
    expect(capnp).not.toContain("tailwind.css");
    expect(capnp).toContain('(name = "BACKEND_URL", text = "ws://127.0.0.1:5173/api")');
  });
});
