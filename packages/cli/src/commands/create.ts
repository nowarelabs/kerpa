import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import { consola } from "consola";

import { BaseCommand, type CommandArgs } from "../base.js";
import { ProjectContext } from "../context.js";
import { GenerateCommand } from "./generate.js";

const template: Record<string, string> = {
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
      },
      dependencies: {
        "@kerpa/auth": "link:../packages/auth",
        "@kerpa/backend": "link:../packages/backend",
        "@kerpa/client": "link:../packages/client",
        "@kerpa/core": "link:../packages/core",
        "@kerpa/dataset": "link:../packages/dataset",
        "@kerpa/format": "link:../packages/format",
        "@kerpa/rpc": "link:../packages/rpc",
        "@kerpa/schema": "link:../packages/schema",
        "capnweb": "0.12.0",
      },
      devDependencies: {
        "typescript": "7.1.0-beta",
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
      exclude: ["src/app"],
    },
    null,
    2,
  ),

  "kerpa.config.ts": `export default {
  db: { migrations: "src/db/migrations" },
  schema: { json: "src/db/schema.json", sql: ["src/db/migrations"] },
  generate: {},
  client: { entry: "src/app/index.ts", html: "src/index.html" },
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

  "src/api.ts": `import { GeneratedApi } from "./api.generated.ts";
import { AuthRpc, createAuth } from "@kerpa/auth";

export class Api extends GeneratedApi {
  readonly #auth: AuthRpc;
  constructor(db: unknown) {
    super(db as never);
    const { auth, AuthRpc: Rpc } = createAuth({});
    this.#auth = new Rpc(auth);
  }
  auth() { return this.#auth; }
}
`,

  "src/services/database.ts": `// Implement for your runtime. See @kerpa/backend (D1SqlClient, Database)
// and the pos-backend reference (services/pos-db.ts) for a full driver.
import type { Database } from "@kerpa/backend";

export async function databaseFor(_env: unknown): Promise<Database> {
  throw new Error("Implement databaseFor() for your runtime (see @kerpa/backend).");
}
`,

  "src/app/_removed": ``, // placeholder
  "src/app/rpc.ts": `import { newWebSocketRpcSession } from "capnweb";
import { ConfigSource, ConfigSessionFactory, PathRouter, RoutedSession, RemoteRecords } from "@kerpa/client";
import { RpcClient } from "@kerpa/rpc";

interface RootApi { todos(): { query(i?: unknown): Promise<unknown>; create(i: unknown): Promise<unknown>; update(i: { id: string; patch: unknown }): Promise<unknown>; delete(i: { id: string }): Promise<unknown> }; }
const routes = new PathRouter<RootApi>()
  .route("todos.query", (root, [i]) => root.todos().query(i))
  .route("todos.create", (root, [i]) => root.todos().create(i))
  .route("todos.update", (root, [i]) => root.todos().update(i as { id: string; patch: unknown }))
  .route("todos.delete", (root, [i]) => root.todos().delete(i as { id: string }));
const sessions = new ConfigSessionFactory(new ConfigSource(), (url) => {
  type Root = RootApi & { [Symbol.dispose](): void };
  const root = newWebSocketRpcSession<RootApi>(url) as unknown as Root;
  return new RoutedSession(root, routes as unknown as PathRouter<Root>);
});
export const rpc = new RpcClient({ sessions });
export const tables = new RemoteRecords(rpc);
export const api = {
  todos: {
    list: () => tables.query<Todo>("todos", {}),
    add: (title: string) => tables.create<Todo>("todos", { title, done: false, created_at: Date.now() }),
    toggle: (id: string, done: boolean) => tables.update<Todo>("todos", id, { done }),
    remove: (id: string) => tables.delete("todos", id),
  },
};
interface Todo { id: string; title: string; done: boolean; created_at: number; }
`,

  "src/app/store.ts": `import { ScopedDataset } from "@kerpa/dataset";
import { api } from "./rpc.ts";

interface Todo { id: string; title: string; done: boolean; created_at: number; }
interface Dataset { todos: Todo[]; }

export class Store extends ScopedDataset<Dataset> {
  constructor() {
    super({ scope: () => "default", empty: () => ({ todos: [] }),
            load: async () => ({ todos: (await api.todos.list()) ?? [] }) });
  }
  async add(title: string) { const t = await api.todos.add(title); if (t) { this.dataset.todos.push(t); this.emit(); } }
  async toggle(t: Todo) { await api.todos.toggle(t.id, !t.done); t.done = !t.done; this.emit(); }
  async remove(t: Todo) { await api.todos.remove(t.id); this.dataset.todos = this.dataset.todos.filter((x) => x !== t); this.emit(); }
}
export const store = new Store();
`,

  "src/app/index.ts": `import { store } from "./store.ts";
void store;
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
    consola.info("  kerpa generate server");
    consola.info("  kerpa dev");
  }
}
