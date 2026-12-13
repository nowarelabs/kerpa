// Atlas is a local-first C4 blueprint studio.
//
// Everything below the domain is generated: the schema module, table services,
// RPC adapters, API facade, typed client, router and the workerd shell. This
// file only declares the schema source, the one capability the UI needs, and
// the local processes the app talks to.

export default {
  db: { migrations: "src/db/migrations" },
  schema: { json: "src/db/schema.json", sql: ["src/db/migrations"] },
  generate: {
    // Change sets are the only write path for the graph. Generic CRUD must
    // never skip the audit trail, so the transport keeps those writes closed.
    blockedWrites: {
      change_sets: ["create", "update", "upsert", "delete"],
      intents: ["create", "update", "upsert", "delete"],
      events: ["create", "update", "upsert", "delete"],
    },
    capabilities: [
      {
        name: "BlueprintApply",
        getter: "blueprintApply",
        module: "src/use_cases/apply_change_set.ts",
        methods: [
          {
            method: "apply",
            operation: "applyChangeSet",
            args: ["input"],
            resultType: {
              module: "src/use_cases/apply_change_set.ts",
              name: "ApplyChangeSetResult",
            },
          },
        ],
      },
    ],
  },
  client: { entry: "src/app/client.ts", html: "src/index.html" },
  server: { entry: "src/index.ts" },
  shell: {
    port: 3010,
    // The studio stylesheet ships as a static asset; there is no CSS build.
    assets: [
      {
        path: "/app.css",
        file: "src/app/styles.css",
        contentType: "text/css; charset=utf-8",
      },
    ],
    services: [
      // The SQLite process started beside the Worker (scripts/serve-db.ts).
      { name: "ATLAS_DB", address: "127.0.0.1:3021" },
    ],
    bindings: [{ name: "ATLAS_DB", type: "service", value: "ATLAS_DB" }],
    outbound: { allow: ["local"] },
  },
  dev: {
    services: [
      {
        name: "db",
        command: "node",
        args: ["scripts/serve-db.ts"],
        healthUrl: "http://127.0.0.1:3021/ping",
      },
    ],
  },
};
