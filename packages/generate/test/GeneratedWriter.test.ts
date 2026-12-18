import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vite-plus/test";

import { GeneratedWriter } from "../src/GeneratedWriter.js";

const roots: string[] = [];

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "kerpa-writer-"));
  roots.push(root);
  return root;
}

afterEach(async () => {
  while (roots.length > 0) await rm(roots.pop()!, { recursive: true, force: true });
});

describe("GeneratedWriter", () => {
  it("writes generated files and skips created-once files that already exist", async () => {
    const root = await tempRoot();
    const writer = new GeneratedWriter(root);
    const first = await writer.apply([
      { path: "src/generated.ts", content: "export const version = 1;\n" },
      { path: "src/owned.ts", content: "export const owned = 1;\n", mode: "create" },
    ]);
    expect(first.written).toEqual(["src/generated.ts", "src/owned.ts"]);
    expect(first.ok).toBe(true);

    const second = await new GeneratedWriter(root).apply([
      { path: "src/generated.ts", content: "export const version = 2;\n" },
      { path: "src/owned.ts", content: "export const owned = 2;\n", mode: "create" },
    ]);
    expect(second.written).toEqual(["src/generated.ts"]);
    expect(second.skipped).toEqual(["src/owned.ts"]);
    expect(second.ok).toBe(true);
    expect(await readFile(join(root, "src/owned.ts"), "utf8")).toContain("owned = 1");
  });

  it("reports missing and stale files in check mode without writing", async () => {
    const root = await tempRoot();
    await mkdir(join(root, "src"), { recursive: true });
    await writeFile(join(root, "src/generated.ts"), "stale\n", "utf8");
    const result = await new GeneratedWriter(root, { check: true }).apply([
      { path: "src/generated.ts", content: "fresh\n" },
      { path: "src/missing.ts", content: "new\n" },
      { path: "src/owned.ts", content: "owned\n", mode: "create" },
    ]);
    expect(result.stale).toEqual(["src/generated.ts"]);
    expect(result.missing).toEqual(["src/missing.ts", "src/owned.ts"]);
    expect(result.ok).toBe(false);
    expect(await readFile(join(root, "src/generated.ts"), "utf8")).toBe("stale\n");
  });

  it("treats an existing created-once file as skipped during check", async () => {
    const root = await tempRoot();
    await mkdir(join(root, "src"), { recursive: true });
    await writeFile(join(root, "src/owned.ts"), "custom\n", "utf8");
    const result = await new GeneratedWriter(root, { check: true }).apply([
      { path: "src/owned.ts", content: "generated\n", mode: "create" },
    ]);
    expect(result.skipped).toEqual(["src/owned.ts"]);
    expect(result.ok).toBe(true);
  });

  it("does not write in dry-run mode", async () => {
    const root = await tempRoot();
    const result = await new GeneratedWriter(root, { dryRun: true }).apply([
      { path: "src/generated.ts", content: "fresh\n" },
    ]);
    expect(result.written).toEqual(["src/generated.ts"]);
    await expect(readFile(join(root, "src/generated.ts"), "utf8")).rejects.toThrow();
  });
});
