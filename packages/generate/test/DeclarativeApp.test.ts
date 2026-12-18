import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it } from "vite-plus/test";

import type { Schema, TableSchema } from "@kerpa/schema";

import { AppShape } from "../src/AppShape.js";
import { ConfigResolver } from "../src/ConfigResolver.js";
import { DurableObjectEmitter } from "../src/DurableObjectEmitter.js";
import { ProjectBuilder } from "../src/ProjectBuilder.js";
import type { GenerateConfig } from "../src/types.js";
import { TableShape } from "../src/TableShape.js";

function column(name: string, type: "TEXT" | "INTEGER" = "TEXT", extra: Partial<TableSchema["columns"][number]> = {}) {
  return {
    name,
    type,
    affinity: type === "INTEGER" ? ("integer" as const) : ("text" as const),
    nullable: false,
    primaryKey: false,
    default: null,
    autoIncrement: false,
    generated: null,
    ...extra,
  };
}

const notes: TableSchema = {
  name: "notes",
  columns: [
    column("id", "TEXT", { primaryKey: true }),
    column("title"),
    column("tags"),
    column("favorited", "INTEGER"),
    column("revision", "INTEGER"),
    column("updated_at", "INTEGER"),
  ],
  primaryKey: ["id"],
  foreignKeys: [],
  uniques: [],
  indexes: [],
  strict: true,
  withoutRowid: false,
};

const schema: Schema = { tables: [notes], fingerprint: "test" };

const input: GenerateConfig = {
  schema,
  runtime: "durable-object" as const,
  codecs: { notes: { tags: "json" as const, favorited: "boolean" as const } },
  updatedAt: { notes: "updated_at" },
  app: {
    entities: [
      {
        table: "notes",
        revisionColumn: "revision",
        toggles: [{ flagColumn: "favorited" }],
        seeds: [
          {
            name: "note-welcome",
            rows: [{ id: "note-welcome", title: "Welcome", tags: ["ideas"], favorited: false, revision: 1, updated_at: 1 }],
          },
        ],
        methods: ["archive"],
      },
    ],
    collections: [{ name: "notes", seed: ["note-welcome"], entity: "notes" }],
    reads: [
      {
        name: "snapshot",
        collection: "notes",
        entity: "notes",
        limit: 50,
        includePresence: true,
        includeStaging: true,
        rowsKey: "notes",
      },
      { name: "notesPage", collection: "notes", entity: "notes", page: true, rowsKey: "notes" },
    ],
    operations: [
      { name: "createNote", kind: "create", entity: "notes", collection: "notes", idPrefix: "note", stage: "note", path: "note.create" },
      { name: "updateNote", kind: "update", entity: "notes", stage: "note", path: "note.update" },
      { name: "deleteNote", kind: "delete", entity: "notes", collection: "notes", stage: "deleted", path: "note.delete" },
      { name: "stageFeed", kind: "custom", policyExport: "stageFeed", path: "feed.stage", retry: true },
    ],
    presence: {},
    staging: {},
    store: { file: "src/store.js", generatedFile: "src/store.generated.ts", cacheKey: "notes:snapshot", workspaceKey: "notes:workspace" },
    ui: { elements: [{ tag: "note-card", title: "Note Card" }, { tag: "note-list", title: "Note List" }] },
  },
};

describe("declarative app model", () => {
  it("resolves entities, collections, reads and operations", () => {
    const config = ConfigResolver.resolve(input);
    const shapes = ConfigResolver.included(config).map((table) => new TableShape(config, table));
    const app = new AppShape(config, shapes);
    expect(app.durable).toBe(true);
    expect(app.entities[0]!.className).toBe("Notes");
    expect(app.collections[0]!.className).toBe("Index");
    expect(app.reads[0]!.rowsKey).toBe("notes");
    expect(app.operations.find((operation) => operation.name === "createNote")!.path).toBe("note.create");
    expect(app.store?.file).toBe("src/store.js");
    expect(shapes.length).toBe(1);
  });

  it("emits migrations, DO classes, API, client, store, policy and UI once", () => {
    const files = ProjectBuilder.build(input);
    const byPath = new Map(files.map((file) => [file.path, file]));
    expect([...byPath.keys()]).toEqual(
      expect.arrayContaining([
        "src/db/migrations/notes.sql",
        "src/db/migrations/index.sql",
        "src/db/migrations/presence.sql",
        "src/db/migrations/staging.sql",
        "src/do/Notes.ts",
        "src/do/Index.ts",
        "src/do/Presence.ts",
        "src/do/Staging.ts",
        "src/app-api.generated.ts",
        "src/api.ts",
        "src/policy/notes.ts",
        "src/policy/app.ts",
        "src/app-client.generated.ts",
        "src/client.app.ts",
        "src/app-router.generated.ts",
        "src/store.generated.ts",
        "src/store.js",
        "src/elements/note-card.js",
        "src/elements/note-card.html",
        "src/elements/note-list.js",
        "src/elements/note-list.html",
        "src/index.ts",
      ]),
    );
    const migration = byPath.get("src/db/migrations/notes.sql")!.content;
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS "notes"');
    expect(migration.startsWith("-- @generated")).toBe(true);
    expect(migration).not.toContain("// @generated");
        expect(byPath.get("src/do/Notes.ts")!.content).toContain("EntityStore");
    expect(byPath.get("src/do/Notes.ts")!.content).toContain("toggleFavorited");
    expect(byPath.get("src/app-api.generated.ts")!.content).toContain("export class GeneratedApi");
    expect(byPath.get("src/app-api.generated.ts")!.content).toContain("presenceJoin");
    expect(byPath.get("src/app-api.generated.ts")!.content).toContain("MISSING_REQUIRED_FIELD");
    expect(byPath.get("src/app-api.generated.ts")!.content).toContain("ackStaged");
    expect(byPath.get("src/app-api.generated.ts")!.content).toContain(
      "input?.all !== false && ids.length === 0",
    );
    expect(byPath.get("src/app-client.generated.ts")!.content).toContain("createNote");
    expect(byPath.get("src/app-client.generated.ts")!.content).toContain("retry: true");
    expect(byPath.get("src/app-client.generated.ts")!.content).toContain("idempotencyKey");
    expect(byPath.get("src/store.generated.ts")!.content).toContain("cacheOnlyOffline");
    expect(byPath.get("src/api.ts")!.mode).toBe("create");
    expect(byPath.get("src/policy/app.ts")!.mode).toBe("create");
    expect(byPath.get("src/elements/note-card.js")!.mode).toBe("create");
    expect(byPath.get("src/index.ts")!.content).toContain("export { Notes }");
  });

  it("delegates an operation to its policy module when one is configured", () => {
    const config: GenerateConfig = {
      ...input,
      app: {
        ...input.app,
        operations: [
          {
            name: "createNote",
            kind: "create",
            entity: "notes",
            collection: "notes",
            idPrefix: "note",
            stage: "note",
            policyModule: "src/policy/app.ts",
            path: "note.create",
          },
        ],
      },
    };
    const files = new Map(ProjectBuilder.build(config).map((file) => [file.path, file.content]));
    const api = files.get("src/app-api.generated.ts")!;
    expect(api).toContain("async createNote(input?: unknown)");
    expect(api).toContain("policy.createNote(this.#policyContext(), input)");
    expect(files.get("src/policy/app.ts")!).toContain("export async function createNote");
    expect(files.get("src/app-client.generated.ts")!).toContain("Promise<NotesRow>");
  });

  it("does not emit the table RPC surface for durable apps", () => {
    const files = ProjectBuilder.build(input);
    const paths = files.map((file) => file.path);
    expect(paths).not.toContain("src/api.generated.ts");
    expect(paths).not.toContain("src/client.generated.ts");
    expect(paths).not.toContain("src/client.ts");
    expect(paths).not.toContain("src/client/router.generated.ts");
  });

  it("emits a local SQLite API, driver and created-once UI without Durable Objects", () => {
    const localInput: GenerateConfig = {
      schema,
      runtime: "local-sqlite",
      layout: { serverEntryFile: "src/worker.ts" },
      localSqlite: {
        envVar: "NOTEMAN_DB_URL",
        defaultUrl: "http://127.0.0.1:3021",
        file: ".data/db.sqlite3",
        service: "noteman-db",
      },
      codecs: { notes: { tags: "json", favorited: "boolean" } },
      types: { notes: { tags: "string[]", favorited: "boolean" } },
      updatedAt: { notes: "updated_at" },
      app: {
        entities: [{ table: "notes", updatedAtColumn: "updated_at" }],
        reads: [
          {
            name: "notes",
            entity: "notes",
            limit: 100,
            rowsKey: "notes",
            orderBy: { column: "updated_at", direction: "desc" },
            path: "notes.list",
          },
        ],
        operations: [
          { name: "createNote", kind: "create", entity: "notes", idPrefix: "note", path: "notes.create" },
          { name: "updateNote", kind: "update", entity: "notes", path: "notes.update" },
          { name: "deleteNote", kind: "delete", entity: "notes", path: "notes.delete" },
          { name: "customStage", kind: "custom", policyExport: "customStage", path: "feed.stage" },
        ],
        store: {
          file: "src/store.js",
          generatedFile: "src/store.generated.ts",
          cacheKey: "notes:snapshot",
        },
        ui: { elements: [{ tag: "note-card", title: "Note Card" }] },
      },
    };
    const files = ProjectBuilder.build(localInput);
    const byPath = new Map(files.map((file) => [file.path, file]));
    expect([...byPath.keys()]).toEqual(
      expect.arrayContaining([
        "src/app-api.generated.ts",
        "src/api.ts",
        "src/app-client.generated.ts",
        "src/client.app.ts",
        "src/app-router.generated.ts",
        "src/services/database.generated.ts",
        "src/services/database.ts",
        "scripts/serve-db.ts",
        "src/worker.ts",
        "src/elements/note-card.js",
      ]),
    );
    expect([...byPath.keys()]).not.toContain("src/do/Notes.ts");
    expect([...byPath.keys()]).not.toContain("src/index.ts");
    expect(byPath.get("src/app-api.generated.ts")!.content).toContain("planner.queryPlans");
    expect(byPath.get("src/app-api.generated.ts")!.content).toContain("EntityStore");
    expect(byPath.get("src/app-client.generated.ts")!.content).toContain("notes.list");
    expect(byPath.get("src/services/database.generated.ts")!.content).toContain("NOTEMAN_DB_URL");
    expect(byPath.get("scripts/serve-db.ts")!.content).toContain("NOTEMAN_DB_PATH");
    expect(byPath.get("src/api.ts")!.mode).toBe("create");
    expect(byPath.get("src/worker.ts")!.mode).toBe("create");
  });

  it("emits syntactically valid TypeScript for durable and local apps", async () => {
    const localConfig: GenerateConfig = {
      schema,
      runtime: "local-sqlite",
      app: {
        entities: [{ table: "notes" }],
        reads: [{ name: "notes", entity: "notes", path: "notes.list" }],
        operations: [
          { name: "createNote", kind: "create", entity: "notes", idPrefix: "note" },
          { name: "updateNote", kind: "update", entity: "notes" },
          { name: "deleteNote", kind: "delete", entity: "notes" },
        ],
        store: { file: "src/store.js", generatedFile: "src/store.generated.ts" },
      },
    };
    const roots: string[] = [];
    const check = async (config: GenerateConfig): Promise<void> => {
      const root = await mkdtemp(join(tmpdir(), "kerpa-syntax-"));
      roots.push(root);
      const files: string[] = [];
      for (const file of ProjectBuilder.build(config)) {
        if (!/\.tsx?$/.test(file.path)) continue;
        const absolute = join(root, ...file.path.split("/"));
        await mkdir(dirname(absolute), { recursive: true });
        await writeFile(absolute, file.content, "utf8");
        files.push(absolute);
      }
      const tsc = new URL("../node_modules/.bin/tsc", import.meta.url).pathname;
      const result = spawnSync(
        tsc,
        [
          "--ignoreConfig",
          "--noEmit",
          "--noCheck",
          "--skipLibCheck",
          "--target",
          "esnext",
          "--module",
          "esnext",
          ...files,
        ],
        { encoding: "utf8" },
      );
      expect(result.status, result.stdout + result.stderr).toBe(0);
    };
    try {
      await check(input);
      await check(localConfig);
    } finally {
      for (const root of roots) await rm(root, { recursive: true, force: true });
    }
    const durableFiles = new Map(
      ProjectBuilder.build(input).map((file) => [file.path, file.content]),
    );
    expect(durableFiles.get("src/store.generated.ts")).toContain("async function createNote(");
    expect(durableFiles.get("src/store.generated.ts")).toContain("async function stageFeed(");
    expect(durableFiles.get("src/db/migrations/notes.sql")).not.toContain(
      "IF NOT EXISTS IF NOT EXISTS",
    );
  });

  it("rejects local reads that include presence or staging", () => {
    const bad: GenerateConfig = {
      schema,
      runtime: "local-sqlite",
      app: {
        entities: [{ table: "notes" }],
        reads: [{ name: "notes", entity: "notes", includePresence: true }],
      },
    };
    expect(() => ProjectBuilder.build(bad)).toThrow(/local-sqlite/);
  });

  it("keeps the plain worker target unchanged", () => {
    const files = ProjectBuilder.build({ schema });
    const paths = files.map((file) => file.path);
    expect(paths).toContain("src/api.generated.ts");
    expect(paths).toContain("src/api.ts");
    expect(paths).toContain("src/client.generated.ts");
    expect(paths).toContain("src/index.ts");
    expect(paths).not.toContain("src/app-api.generated.ts");
  });
});
