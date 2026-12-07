import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import { consola } from "consola";

import { BaseCommand, type CommandArgs } from "../base.js";
import { ProjectContext } from "../context.js";
import { GenerateCommand } from "./generate.js";

/**
 * The published Kerpa version `kerpa create` installs. A scaffolded project
 * installs the published `@kerpa/*` packages at this version.
 */
const KERPA_VERSION = "0.1.0";

/**
 * The scaffolded files. Exported so the CLI tests can assert that the template
 * stays in step with generated code (the Api constructor, the generated
 * router, the published versions).
 */
export const template: Record<string, string> = {
  "package.json": JSON.stringify(
    {
      name: "__NAME__",
      version: "0.1.0",
      private: true,
      type: "module",
      scripts: {
        dev: "kerpa dev",
        build: "kerpa build",
        check: "kerpa check",
        "db:schema": "kerpa db schema",
        generate: "kerpa generate",
        typecheck: "kerpa typecheck",
      },
      dependencies: {
        "@kerpa/auth": KERPA_VERSION,
        "@kerpa/backend": KERPA_VERSION,
        "@kerpa/client": KERPA_VERSION,
        "@kerpa/core": KERPA_VERSION,
        "@kerpa/dataset": KERPA_VERSION,
        "@kerpa/format": KERPA_VERSION,
        "@kerpa/rpc": KERPA_VERSION,
        "@kerpa/schema": KERPA_VERSION,
        capnweb: "0.12.0",
      },
      devDependencies: {
        "@cloudflare/workers-types": "^5.20261203.1",
        "@kerpa/cli": KERPA_VERSION,
        typescript: "7.1.0-beta",
        "vite-plus": "1.2.0",
      },
    },
    null,
    2,
  ),

  "tsconfig.json": JSON.stringify(
    {
      compilerOptions: {
        target: "esnext",
        lib: ["esnext"],
        module: "esnext",
        moduleResolution: "bundler",
        strict: true,
        noEmit: true,
        allowImportingTsExtensions: true,
        skipLibCheck: true,
        types: ["@cloudflare/workers-types"],
      },
      include: ["src"],
      // Browser code has its own config: DOM globals conflict with the
      // worker's HTMLRewriter types when both are enabled at once. Screens are
      // browser elements too, even though they live outside `src/app`.
      exclude: ["src/app", "src/screens"],
    },
    null,
    2,
  ),

  "tsconfig.app.json": JSON.stringify(
    {
      compilerOptions: {
        target: "esnext",
        lib: ["esnext", "dom", "dom.iterable"],
        module: "esnext",
        moduleResolution: "bundler",
        strict: true,
        noEmit: true,
        allowImportingTsExtensions: true,
        skipLibCheck: true,
        types: ["vite-plus/client"],
      },
      include: ["src/app", "src/screens", "src/types"],
    },
    null,
    2,
  ),

  "kerpa.config.ts": `export default {
  db: { migrations: "src/db/migrations" },
  schema: { json: "src/db/schema.json", sql: ["src/db/migrations"] },
  generate: {},
  client: { entry: "src/app/client.ts", html: "src/index.html" },
  server: { entry: "src/index.ts" },
  shell: {
    bindings: [{ name: "BACKEND_URL", type: "text", value: "ws://localhost:5173/api", exposeToClient: true }],
  },
  dev: {
    services: [{ name: "backend", command: "kerpa", args: ["start"], port: 5173, healthUrl: "http://127.0.0.1:5173/healthz" }],
    proxy: { "/api": "http://127.0.0.1:5173" },
  },
};
`,

  "src/db/migrations/0001_todos.sql": `CREATE TABLE todos (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
`,

  "src/env.d.ts": `declare global { namespace Cloudflare { interface Env {} } interface Env extends Cloudflare.Env {} } export {};

`,

  "src/index.html": `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>__NAME__</title>
  </head>

  <body>
    <main>
      <h1>__NAME__</h1>
      <form data-add>
        <label for="title">New todo</label>
        <input id="title" name="title" data-title autocomplete="off" required />
        <button type="submit">Add</button>
      </form>
      <ul data-todos aria-live="polite"></ul>
    </main>
    <script type="module" src="/client.js"></script>
  </body>
</html>
`,

  "src/api.ts": `import { AuthRpc, createAuth } from "@kerpa/auth";
import type { Database, Scope } from "@kerpa/backend";

import { GeneratedApi } from "./api.generated.ts";

/**
 * The transport facade. Extend \`GeneratedApi\` with routes the schema cannot
 * describe (auth, cells, use cases). \`kerpa generate\` writes this file once
 * and never overwrites it.
 */
export class Api extends GeneratedApi {
  readonly #auth: AuthRpc;

  constructor(db: Database, scope?: Scope | null) {
    super(db, scope);
    const { auth, AuthRpc: Rpc } = createAuth({});
    this.#auth = new Rpc(auth);
  }

  auth(): AuthRpc {
    return this.#auth;
  }
}
`,

  "src/services/database.ts": `// Implement for your runtime. See @kerpa/backend (D1SqlClient, Database)
// and the pos-backend reference (services/pos-db.ts) for a full driver.
import type { Database } from "@kerpa/backend";

export async function databaseFor(_env: unknown): Promise<Database> {
  throw new Error("Implement databaseFor() for your runtime (see @kerpa/backend).");
}
`,

  "src/app/rpc.ts": `import { ConfigSessionFactory, ConfigSource, type PathRouter, RoutedSession } from "@kerpa/client";
import { RpcClient } from "@kerpa/rpc";
import { newWebSocketRpcSession } from "capnweb";

import type { GeneratedApi } from "../api.generated.ts";
import { Client } from "../client.ts";
// Written by \`kerpa generate\`: one route per generated dotted path.
import { createPathRouter } from "../client/router.generated.ts";

type Root = GeneratedApi & { [Symbol.dispose](): void };

const routes = createPathRouter() as unknown as PathRouter<Root>;
const sessions = new ConfigSessionFactory(new ConfigSource(), (url) => {
  const root = newWebSocketRpcSession<GeneratedApi>(url) as unknown as Root;
  return new RoutedSession(root, routes);
});

export const rpc = new RpcClient({ sessions });
export const client = new Client(rpc);
`,

  "src/app/store.ts": `import { ScopedDataset } from "@kerpa/dataset";

import type { TodosRow } from "../services/todos/table.ts";
import { client } from "./rpc.ts";

interface Dataset {
  todos: TodosRow[];
}

/**
 * One document per scope, hydrated from the generated client. The browser
 * renders the optimistic document first, then the backend snapshot replaces
 * it when \`hydrate()\` resolves.
 */
export class Store extends ScopedDataset<Dataset> {
  constructor() {
    super({
      scope: () => "default",
      empty: () => ({ todos: [] }),
      load: async () => ({ todos: (await client.todos.query({})).rows }),
    });
  }

  async add(title: string): Promise<void> {
    const todo = await client.todos.create({ title, done: 0, created_at: Date.now() });
    this.dataset.todos.push(todo);
    this.emit();
  }

  async toggle(todo: TodosRow): Promise<void> {
    const done = todo.done === 1 ? 0 : 1;
    await client.todos.update({ id: todo.id!, patch: { done } });
    todo.done = done;
    this.emit();
  }

  async remove(todo: TodosRow): Promise<void> {
    await client.todos.delete({ id: todo.id! });
    this.dataset.todos = this.dataset.todos.filter((candidate) => candidate !== todo);
    this.emit();
  }
}

export const store = new Store();
`,

  "src/app/client.ts": `import { store } from "./store.ts";

const list = document.querySelector<HTMLUListElement>("[data-todos]");
const form = document.querySelector<HTMLFormElement>("[data-add]");
const title = document.querySelector<HTMLInputElement>("[data-title]");

function render(): void {
  if (list === null) return;
  list.replaceChildren(
    ...store.dataset.todos.map((todo) => {
      const item = document.createElement("li");
      const label = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = todo.done === 1;
      checkbox.addEventListener("change", () => void store.toggle(todo));
      label.append(checkbox, document.createTextNode(\` \${todo.title ?? ""}\`));

      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";
      remove.addEventListener("click", () => void store.remove(todo));

      item.append(label, remove);
      return item;
    }),
  );
}

form?.addEventListener("submit", (event) => {
  event.preventDefault();
  const value = title?.value.trim() ?? "";
  if (value === "") return;
  if (title !== null) title.value = "";
  void store.add(value);
});

store.addEventListener("change", render);
render();
void store.hydrate().then(render);
`,
};

export class CreateCommand extends BaseCommand {
  readonly subcommands: BaseCommand[] = [];

  toCitty() {
    const base = super.toCitty();
    // `create` runs before any package.json exists, so it must not load a
    // project context.
    const originalRun = base.run;
    base.run = async ({ args }: { args: Record<string, unknown> }) => {
      const root = (args.root as string | undefined) ?? process.cwd();
      const context = { root, name: String(args.name ?? "") } as unknown as ProjectContext;
      try {
        return await this.run(context, args as unknown as CommandArgs);
      } catch (error) {
        const { consola } = await import("consola");
        consola.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
      }
    };
    return base;
  }
  readonly description = "Scaffold a new Kerpa full-stack project.";

  readonly args = {
    name: { type: "positional" as const, description: "Project directory name.", required: true },
  };

  get name(): string {
    return "create";
  }

  async run(_context: ProjectContext, args: CommandArgs) {
    const name = String(args.name ?? args._?.[0] ?? "").trim();
    if (!name) throw new Error("Usage: kerpa create <name>");

    const root = resolve(process.cwd(), name);
    await mkdir(root, { recursive: true });

    for (const [relative, content] of Object.entries(template)) {
      const target = resolve(root, relative);
      await mkdir(resolve(target, ".."), { recursive: true });
      await writeFile(target, content.replace(/__NAME__/g, name), "utf8");
    }

    consola.success(`Scaffolded ${name}.`);
    consola.info("Next:");
    consola.info(`  cd ${name}`);
    consola.info("  kerpa db schema");
    consola.info("  kerpa generate");
    consola.info("  kerpa dev");
  }
}
