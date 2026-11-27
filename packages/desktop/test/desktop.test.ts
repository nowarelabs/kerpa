import { mkdtempSync, existsSync, readFileSync, rmSync } from "node:fs";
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
      app: { windows: Array<{ title: string; width: number; height: number }> };
    };
    expect(conf.productName).toBe("Demo Shell");
    expect(conf.identifier).toBe("dev.example.demo");
    expect(conf.build.devUrl).toBe("http://127.0.0.1:4200");
    expect(conf.app.windows[0]).toMatchObject({ title: "Demo Shell", width: 1024, height: 768 });
    expect(files[1]!.content).toContain('name = "demo-shell"');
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
});
