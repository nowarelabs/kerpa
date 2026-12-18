// Validates what the application configured and resolves the defaults.
//
// The schema fixes names and shapes. The application fixes policy: which
// normaliser tag a column gets, which columns the planner fills in, and which
// tables generic CRUD must not write. Resolution is the one place those policy
// functions are normalised into signatures the emitters can rely on.

import type { Schema, TableSchema } from "@kerpa/schema";

import { DefaultInference } from "./DefaultInference.js";
import { GenerateError } from "./GenerateError.js";
import { NormaliserInference } from "./NormaliserInference.js";
import type { GenerateConfig, ProjectLayout, ResolvedConfig } from "./types.js";

export class ConfigResolver {
  static readonly defaultLayout: ProjectLayout = {
    schemaFile: "src/db/schema.generated.ts",
    relationsFile: "src/db/relations.generated.ts",
    plannerFile: "src/db/planner.generated.ts",
    normalisersFile: "src/db/normalisers.ts",
    validationFile: "src/db/validation.generated.ts",
    servicesDir: "src/services",
    queriesDir: "src/db/queries",
    rpcDir: "src/rpcs",
    useCasesDir: "src/use_cases",
    capabilityUseCaseDir: "src/use_cases/capabilities",
    queryPolicyDir: "src/use_cases/queries",
    mutationDir: "src/use_cases/mutations",
    cellsDir: "src/cells",
    datasetsDir: "src/datasets",
    screensDir: "src/screens",
    opsScreensDir: "src/screens/ops",
    i18nDir: "src/i18n",
    serviceWorkerFile: "src/sw.ts",
    manifestFile: "public/manifest.webmanifest",
    routerFile: "src/client/router.generated.ts",
    testsDir: "test",
    deployDir: "deploy",
    registryFile: "src/services/registry.generated.ts",
    registryIndexFile: "src/services/registry.ts",
    apiFile: "src/api.generated.ts",
    apiIndexFile: "src/api.ts",
    clientFile: "src/client.generated.ts",
    clientIndexFile: "src/client.ts",
    serverEntryFile: "src/index.ts",
    envFile: "src/env.d.ts",
    migrationsDir: "src/db/migrations",
    doDir: "src/do",
    policyDir: "src/policy",
    storeFile: "src/store.generated.ts",
    storeIndexFile: "src/store.ts",
    appClientFile: "src/app-client.generated.ts",
    appClientIndexFile: "src/client.app.ts",
    appRouterFile: "src/app-router.generated.ts",
    appApiFile: "src/app-api.generated.ts",
    appApiIndexFile: "src/api.ts",
    elementsDir: "src/elements",
  };

  static readonly defaultTags = ["text", "email", "sku", "phone"];

  static resolve(config: GenerateConfig): ResolvedConfig {
    this.assertSchema(config.schema);
    this.assertKnownTables(config);

    const layout = { ...ConfigResolver.defaultLayout, ...config.layout };
    for (const [key, value] of Object.entries(layout)) {
      if (typeof value !== "string" || value.trim() === "") {
        throw new GenerateError("INVALID_LAYOUT", `layout.${key} must be a non-empty path.`);
      }
    }

    const tags = [...(config.normaliserTags ?? ConfigResolver.defaultTags)].sort();
    const normaliser =
      config.normaliser ?? ((table, column) => NormaliserInference.of(tags, table, column));
    const defaults = config.defaults ?? DefaultInference.of;

    return {
      schema: config.schema,
      layout,
      backendImport: config.backendImport ?? "@kerpa/backend",
      clientPrefix: ConfigResolver.prefix(config.clientPrefix),
      normaliserTags: tags,
      normaliser: (table, column) => normaliser(table, column) ?? null,
      defaults: (table, column) => defaults(table, column) ?? null,
      blockedWrites: config.blockedWrites ?? {},
      types: config.types ?? {},
      codecs: config.codecs ?? {},
      updatedAt: config.updatedAt ?? {},
      include: config.include,
      exclude: config.exclude ?? [],
      emitRegistryIndex: config.emitRegistryIndex ?? true,
      header: config.header,
      queries: config.queries ?? [],
      capabilities: config.capabilities ?? [],
      capabilityRuntime: config.capabilityRuntime,
      scoping: config.scoping,
      validators: config.validators ?? {},
      datasets: config.datasets ?? [],
      sync: config.sync,
      screens: config.screens ?? [],
      opsScreens: config.opsScreens,
      pwa: config.pwa,
      i18n: config.i18n,
      worker: config.worker,
      runtime: config.runtime ?? "worker",
      app: config.app ?? {},
      localSqlite: config.localSqlite ?? {},
      tests: {
        enabled: config.tests?.enabled ?? false,
        tables: config.tests?.tables ?? true,
        client: config.tests?.client ?? true,
      },
      deployment: {
        targets: config.deployment?.targets ?? ["cloudflare", "workerd", "docker"],
      },
    };
  }

  /** Tables the generator emits, in schema order (already alphabetical). */
  static included(config: ResolvedConfig): TableSchema[] {
    return config.schema.tables.filter((table) => {
      if (config.exclude.includes(table.name)) return false;
      if (config.include !== undefined && !config.include.includes(table.name)) return false;
      return true;
    });
  }

  private static prefix(value: string | undefined): string {
    const raw = (value ?? "").trim().replace(/\.+$/, "");
    if (raw === "") return "";

    const segment = /^[A-Za-z_][A-Za-z0-9_-]*$/;
    if (!raw.split(".").every((part) => segment.test(part))) {
      throw new GenerateError(
        "INVALID_CLIENT_PREFIX",
        `clientPrefix ${JSON.stringify(value)} must be dotted identifiers.`,
      );
    }

    return raw;
  }

  private static assertSchema(schema: Schema): void {
    if (!schema || !Array.isArray(schema.tables)) {
      throw new GenerateError(
        "INVALID_CONFIG",
        "GenerateConfig.schema must be a canonical Schema.",
      );
    }
  }

  private static assertKnownTables(config: GenerateConfig): void {
    const known = new Set(config.schema.tables.map((table) => table.name));

    for (const table of Object.keys(config.blockedWrites ?? {})) {
      this.assertKnown(known, table, "blockedWrites");
    }
    for (const table of config.include ?? []) {
      this.assertKnown(known, table, "include");
    }
    for (const table of config.exclude ?? []) {
      this.assertKnown(known, table, "exclude");
    }
    for (const table of config.scoping?.tables ?? []) {
      this.assertKnown(known, table, "scoping.tables");
    }
    for (const [table, columns] of Object.entries(config.codecs ?? {})) {
      this.assertKnown(known, table, "codecs");
      const declared = new Set(
        config.schema.tables.find((candidate) => candidate.name === table)?.columns.map((column) => column.name),
      );
      for (const [column, codec] of Object.entries(columns)) {
        if (!declared.has(column)) {
          throw new GenerateError(
            "UNKNOWN_COLUMN",
            `codecs.${table}.${column} does not name a column of ${table}.`,
          );
        }
        if (codec !== "json" && codec !== "boolean") {
          throw new GenerateError(
            "INVALID_CODEC",
            `codecs.${table}.${column} must be "json" or "boolean".`,
          );
        }
      }
    }
    for (const [table, column] of Object.entries(config.updatedAt ?? {})) {
      this.assertKnown(known, table, "updatedAt");
      const declared = config.schema.tables
        .find((candidate) => candidate.name === table)
        ?.columns.some((candidate) => candidate.name === column);
      if (!declared) {
        throw new GenerateError(
          "UNKNOWN_COLUMN",
          `updatedAt.${table} names ${column}, which is not a column of ${table}.`,
        );
      }
    }
    for (const [table, rules] of Object.entries(config.validators ?? {})) {
      this.assertKnown(known, table, "validators");
      const columns = new Set(
        config.schema.tables.find((candidate) => candidate.name === table)?.columns.map((column) => column.name),
      );
      for (const column of Object.keys(rules)) {
        if (!columns.has(column)) {
          throw new GenerateError(
            "UNKNOWN_COLUMN",
            `validators.${table}.${column} does not name a column of ${table}.`,
          );
        }
      }
    }
    for (const dataset of config.datasets ?? []) {
      for (const source of dataset.sources) {
        this.assertKnown(known, source.table, `datasets.${dataset.name}`);
      }
    }
    for (const screen of config.screens ?? []) {
      this.assertKnown(known, screen.table, "screens");
    }
    for (const entity of config.app?.entities ?? []) {
      this.assertKnown(known, entity.table, "app.entities");
    }
    for (const collection of config.app?.collections ?? []) {
      if (collection.entity !== undefined) {
        this.assertKnown(known, collection.entity, `app.collections.${collection.name}`);
      }
    }
    for (const read of config.app?.reads ?? []) {
      this.assertKnown(known, read.entity, `app.reads.${read.name}`);
    }
    for (const operation of config.app?.operations ?? []) {
      if (operation.entity !== undefined) {
        this.assertKnown(known, operation.entity, `app.operations.${operation.name}`);
      }
    }
    for (const table of [
      config.sync?.outboxTable,
      config.sync?.cursorTable,
      config.sync?.archiveTable,
    ]) {
      if (table !== undefined) this.assertKnown(known, table, "sync");
    }
  }

  private static assertKnown(known: Set<string>, table: string, field: string): void {
    if (!known.has(table)) {
      throw new GenerateError(
        "UNKNOWN_TABLE",
        `${field} names ${table}, which is not in the schema.`,
      );
    }
  }
}
