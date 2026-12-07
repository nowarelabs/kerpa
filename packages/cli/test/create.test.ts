import { describe, expect, it } from "vite-plus/test";

import { template } from "../src/commands/create.js";

describe("kerpa create template", () => {
  it("installs the published packages and the worker types", () => {
    const pkg = JSON.parse(template["package.json"]!) as {
      scripts: Record<string, string>;
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };

    expect(pkg.scripts.typecheck).toBe("kerpa typecheck");
    expect(pkg.dependencies["@kerpa/client"]).toBeDefined();
    expect(pkg.dependencies["@kerpa/dataset"]).toBeDefined();
    expect(pkg.dependencies["@kerpa/rpc"]).toBeDefined();
    expect(pkg.devDependencies["@kerpa/cli"]).toBeDefined();
    expect(pkg.devDependencies["@cloudflare/workers-types"]).toBeDefined();
  });

  it("type-checks the worker and the browser app with separate configs", () => {
    const worker = JSON.parse(template["tsconfig.json"]!) as {
      compilerOptions: { lib: string[]; types: string[] };
      include: string[];
      exclude?: string[];
    };
    const app = JSON.parse(template["tsconfig.app.json"]!) as {
      compilerOptions: { lib: string[]; types: string[] };
      include: string[];
    };

    expect(worker.include).toEqual(["src"]);
    expect(worker.exclude).toEqual(["src/app", "src/screens"]);
    expect(worker.compilerOptions.types).toContain("@cloudflare/workers-types");
    expect(worker.compilerOptions.lib).not.toContain("dom");

    expect(app.include).toEqual(["src/app", "src/screens", "src/types"]);
    expect(app.compilerOptions.lib).toContain("dom");
    expect(app.compilerOptions.types).toContain("vite-plus/client");
  });

  it("extends the generated API with the generated constructor signature", () => {
    const api = template["src/api.ts"]!;

    expect(api).toContain("constructor(db: Database, scope?: Scope | null)");
    expect(api).toContain("super(db, scope)");
  });

  it("uses the generated router and typed client instead of a handwritten table", () => {
    const rpc = template["src/app/rpc.ts"]!;

    expect(rpc).toContain("createPathRouter()");
    expect(rpc).toContain("new Client(rpc)");
    expect(rpc).not.toContain("RemoteRecords");
    expect(rpc).not.toContain('route("todos.');
  });

  it("loads the store through the generated client", () => {
    const store = template["src/app/store.ts"]!;

    expect(store).toContain("TodosRow");
    expect(store).toContain("client.todos.query");
    expect(store).not.toContain("api.todos");
  });

  it("serves the client bundle from the document", () => {
    expect(template["src/index.html"]).toContain('src="/client.js"');
    expect(template["src/app/client.ts"]).toContain("store.hydrate()");
  });
});
