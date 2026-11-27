import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vite-plus/test";

import { DesktopRunner, TauriPreset } from "../src/index.ts";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("TauriPreset & DesktopRunner", () => {
  it("generates Tauri v2 configuration and Rust files without app-specific assumptions", () => {
    const files = TauriPreset.files({
      productName: "Demo Shell",
      identifier: "dev.example.demo",
      devUrl: "http://127.0.0.1:4200",
      width: 1024,
      height: 768,
    });

    expect(files.map((f) => f.path)).toEqual([
      "src-tauri/tauri.conf.json",
      "src-tauri/Cargo.toml",
      "src-tauri/build.rs",
      "src-tauri/src/main.rs",
      "dist/index.html",
    ]);

    const conf = JSON.parse(files[0]!.content) as {
      productName: string;
      identifier: string;
      build: { devUrl: string };
      app: { windows: Array<{ title: string; width: number; height: number; url?: string }> };
    };
    expect(conf.productName).toBe("Demo Shell");
    expect(conf.identifier).toBe("dev.example.demo");
    expect(conf.build.devUrl).toBe("http://127.0.0.1:4200");
    expect(conf.app.windows[0]).toMatchObject({ title: "Demo Shell", width: 1024, height: 768 });
    expect(conf.app.windows[0]).not.toHaveProperty("url");
    expect(files[1]!.content).toContain('name = "demo-shell"');
  });

  it("uses a window URL only when explicitly configured", () => {
    const conf = JSON.parse(
      TauriPreset.tauriConf({
        productName: "Remote Shell",
        identifier: "dev.example.remote",
        devUrl: "http://127.0.0.1:4200",
        windowUrl: "https://app.example.com",
      }),
    ) as { app: { windows: Array<{ url?: string }> } };

    expect(conf.app.windows[0]?.url).toBe("https://app.example.com");
  });

  it("derives a valid Cargo package name from an npm-style product name", () => {
    expect(
      TauriPreset.cargoToml({ productName: "@acme/my.app", identifier: "dev.acme.app" }),
    ).toContain('name = "acme-my-app"');
    expect(() =>
      TauriPreset.cargoToml({
        productName: "Demo",
        identifier: "dev.example.demo",
        packageName: "@acme/my.app",
      }),
    ).toThrow(/Invalid desktop packageName/);
  });

  it("scaffolds files on disk via DesktopRunner.init()", () => {
    const root = mkdtempSync(join(tmpdir(), "kerpa-desktop-"));
    tempDirs.push(root);

    const runner = new DesktopRunner(root, {
      productName: "Sample Desktop",
      identifier: "dev.example.sample",
    });
    const written = runner.init();

    expect(written).toHaveLength(5);
    expect(existsSync(join(root, "src-tauri/tauri.conf.json"))).toBe(true);
    expect(readFileSync(join(root, "src-tauri/src/main.rs"), "utf8")).toContain(
      "failed to start Sample Desktop",
    );
  });

  it("rejects paths outside the project root before writing files", () => {
    const root = mkdtempSync(join(tmpdir(), "kerpa-desktop-"));
    tempDirs.push(root);

    const runner = new DesktopRunner(root, {
      productName: "Unsafe Desktop",
      identifier: "dev.example.unsafe",
      tauriDir: "../outside",
    });

    expect(() => runner.init()).toThrow(/must stay inside the project root/);
    expect(readdirSync(root)).toEqual([]);
  });

  it("refuses to overwrite existing files unless forced", () => {
    const root = mkdtempSync(join(tmpdir(), "kerpa-desktop-"));
    tempDirs.push(root);

    const runner = new DesktopRunner(root, {
      productName: "Sample Desktop",
      identifier: "dev.example.sample",
    });
    runner.init();
    const configPath = join(root, "src-tauri/tauri.conf.json");
    writeFileSync(configPath, "custom");

    expect(() => runner.init()).toThrow(/Refusing to overwrite/);
    expect(readFileSync(configPath, "utf8")).toBe("custom");
    expect(runner.init({ force: true })).toHaveLength(5);
    expect(readFileSync(configPath, "utf8")).not.toBe("custom");
  });
});
