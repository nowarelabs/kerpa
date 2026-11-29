import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vite-plus/test";

import {
  BindingCheck,
  CellExportCheck,
  DomHarness,
  FreshnessCheck,
  InvariantRunner,
  NoInnerHtmlCheck,
  renderTemplateDeclarations,
  TemplateGraphCheck,
} from "../src/index.ts";
import { Pages } from "@kerpa/content-mapper";

const tempDirs: string[] = [];

function makeTempProject(): string {
  const dir = mkdtempSync(join(tmpdir(), "kerpa-testing-"));
  tempDirs.push(dir);
  mkdirSync(join(dir, "src"), { recursive: true });
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("DomHarness", () => {
  it("installs globals, mounts elements, flushes updates, and disposes", async () => {
    const harness = new DomHarness();
    const mounted = harness.mount("div", { id: "sample", textContent: "hello" });

    expect(harness.query("#sample")?.textContent).toBe("hello");
    await mounted.flush();
    mounted.unmount();
    expect(harness.query("#sample")).toBeNull();
    harness.dispose();
  });

  it("registers templates in the test document", () => {
    const harness = new DomHarness();
    const tpl = harness.addTemplate("demo-item", "<span data-slot='name'></span>");
    expect(tpl.id).toBe("demo-item");
    expect(harness.query("template#demo-item")).toBe(tpl);
    harness.dispose();
  });
});

describe("NoInnerHtmlCheck", () => {
  it("flags .innerHTML assignments and respects ignore list", () => {
    const root = makeTempProject();
    writeFileSync(join(root, "src/bad.ts"), 'el.innerHTML = "<p>unsafe</p>";\n');
    writeFileSync(join(root, "src/allowed.ts"), 'el.innerHTML = "<p>exempt</p>";\n');
    writeFileSync(join(root, "src/clean.ts"), 'el.textContent = "safe";\n');

    const check = new NoInnerHtmlCheck({ ignore: ["src/allowed.ts"] });
    const result = check.run({ root });

    expect(result.ok).toBe(false);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.file).toBe("src/bad.ts");
  });
});

describe("TemplateGraphCheck & FreshnessCheck", () => {
  it("verifies template graph, orphans, and declaration freshness", () => {
    const root = makeTempProject();
    mkdirSync(join(root, "src/templates"), { recursive: true });
    mkdirSync(join(root, "src/types"), { recursive: true });

    writeFileSync(
      join(root, "src/templates/app-shell.template.html"),
      '<template id="app-shell"><app-item></app-item></template>\n',
    );
    writeFileSync(
      join(root, "src/templates/app-item.template.html"),
      '<template id="app-item"><span data-slot="name"></span></template>\n',
    );

    const graph = new TemplateGraphCheck({ allowOrphans: ["app-shell"] });
    expect(graph.run({ root }).ok).toBe(true);

    const pages = Pages.discover({ root });
    const declarations = renderTemplateDeclarations(pages);

    const freshness = new FreshnessCheck();
    expect(freshness.run({ root }).ok).toBe(false);

    writeFileSync(join(root, "src/types/templates.d.ts"), declarations);
    expect(freshness.run({ root }).ok).toBe(true);
  });

  it("detects inverted enabled-boolean bindings", () => {
    const root = makeTempProject();
    mkdirSync(join(root, "src/templates"), { recursive: true });
    writeFileSync(
      join(root, "src/templates/pay-btn.template.html"),
      '<template id="pay-btn"><button data-slot="canPay:boolean" data-bind="canPay:prop:disabled"></button></template>\n',
    );

    const graph = new TemplateGraphCheck({ allowOrphans: ["pay-btn"] });
    const result = graph.run({ root });
    expect(result.ok).toBe(false);
    expect(result.findings.some((f) => f.code === "inverted-boolean-binding")).toBe(true);
  });

  it("reports nothing to check when a project has no templates", () => {
    const root = mkdtempSync(join(tmpdir(), "kerpa-testing-"));
    tempDirs.push(root);

    expect(new TemplateGraphCheck().run({ root }).ok).toBe(true);
    expect(new FreshnessCheck().run({ root }).ok).toBe(true);
  });

  it("fails when a configured templates directory is missing", () => {
    const root = makeTempProject();
    const result = new TemplateGraphCheck({
      templatesDir: "src/missing",
      required: true,
    }).run({ root });

    expect(result.ok).toBe(false);
    expect(result.findings[0]?.code).toBe("missing-templates-dir");
  });

  it("still checks generated files when there are no templates", () => {
    const root = makeTempProject();
    const files = [{ path: "workerd.capnp", expected: "binding" }];

    expect(new FreshnessCheck({ files }).run({ root }).ok).toBe(false);
    writeFileSync(join(root, "workerd.capnp"), "binding");
    expect(new FreshnessCheck({ files }).run({ root }).ok).toBe(true);
  });
});

describe("CellExportCheck", () => {
  it("requires cell barrel, worker, namespace, and binding exports", () => {
    const root = makeTempProject();
    mkdirSync(join(root, "src/cells"), { recursive: true });
    writeFileSync(
      join(root, "src/cells/sync.cell.ts"),
      'import { CellBase } from "@kerpa/backend";\nexport class SyncCell extends CellBase<unknown> {}\n',
    );
    writeFileSync(join(root, "src/cells/index.ts"), 'export { SyncCell } from "./sync.cell.js";\n');
    writeFileSync(join(root, "src/index.ts"), 'export * from "./cells/index.js";\n');
    writeFileSync(
      join(root, "workerd.capnp"),
      `const worker :Workerd.Worker = (
        durableObjectNamespaces = [ (className = "SyncCell") ],
        bindings = [ (name = "SYNC_CELL", durableObjectNamespace = (className = "SyncCell")) ]
      );`,
    );

    const check = new CellExportCheck({ workerEntry: "src/index.ts" });
    expect(check.run({ root }).ok).toBe(true);

    writeFileSync(join(root, "src/cells/index.ts"), "export {};\n");
    const result = check.run({ root });
    expect(result.ok).toBe(false);
    expect(result.findings.some((finding) => finding.code === "missing-cell-barrel-export")).toBe(
      true,
    );
  });
});

describe("BindingCheck & InvariantRunner", () => {
  it("validates workerd.capnp bindings and Env interface", async () => {
    const root = makeTempProject();
    writeFileSync(
      join(root, "workerd.capnp"),
      `const worker :Workerd.Worker = (
        modules = [ (name = "server", esModule = embed "build/server.js") ],
        bindings = [ (name = "BACKEND_URL", text = "http://localhost:5173") ]
      );`,
    );
    writeFileSync(
      join(root, "src/server.ts"),
      `interface Env { BACKEND_URL: string; }
       export default { fetch() { return new Response("ok"); } };`,
    );

    const runner = new InvariantRunner([
      new BindingCheck({
        serverEntry: "src/server.ts",
        bindings: [{ name: "BACKEND_URL" }],
        modules: ["server"],
      }),
    ]);
    const summary = await runner.runAll({ root });
    expect(summary.ok).toBe(true);
  });

  it("reports missing bindings from workerd.capnp and Env", async () => {
    const root = makeTempProject();
    writeFileSync(
      join(root, "workerd.capnp"),
      `const worker :Workerd.Worker = ( modules = [], bindings = [] );`,
    );
    writeFileSync(
      join(root, "src/server.ts"),
      `interface Env {}\nexport default { fetch() { return new Response("ok"); } };`,
    );

    const check = new BindingCheck({
      serverEntry: "src/server.ts",
      bindings: [{ name: "API_URL" }],
      modules: ["server"],
    });
    const result = check.run({ root });
    expect(result.ok).toBe(false);
    expect(result.findings.map((f) => f.code)).toEqual([
      "missing-capnp-binding",
      "missing-capnp-module",
      "missing-env-binding",
    ]);
  });
});
