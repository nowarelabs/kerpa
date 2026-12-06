import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { consola } from "consola";
import { RelationGraph, SchemaDiffer, SchemaMigration, readSqlFiles } from "@kerpa/schema";

import { BaseCommand, type CommandArgs } from "../base.js";
import type { ProjectContext } from "../context.js";
import { loadKerpaConfig } from "../project-config.js";
import {
  DEFAULT_SCHEMA_JSON,
  canonicalSchemaFile,
  loadSchema,
  readCommittedSchema,
  readSchemaFromSource,
} from "../schema-source.js";
import { checkGeneratedProject } from "./generate.js";
import { sqlSources } from "../sql.js";

const schemaArg = {
  type: "string" as const,
  description: "Use this committed schema.json.",
};

export class DbCommand extends BaseCommand {
  readonly description = "Inspect, write and verify the schema.";

  readonly subcommands = [
    new DbSchemaCommand(),
    new DbCheckCommand(),
    new DbMigrateCommand(),
    new DbDiffCommand(),
    new DbSeedCommand(),
    new DbStatusCommand(),
    new DbRelationsCommand(),
    new DbVerifyCommand(),
  ];

  async run(_context: ProjectContext, args: CommandArgs) {
    if (args._.length > 0) return;
    consola.info("usage: kerpa db <schema|check|migrate|relations|verify>");
  }
}

class DbSchemaCommand extends BaseCommand {
  readonly description = "Write the canonical schema.json from the database or migrations.";

  readonly args = {
    output: {
      type: "string" as const,
      description: `Where to write the JSON. Defaults to ${DEFAULT_SCHEMA_JSON}.`,
    },
    check: {
      type: "boolean" as const,
      description: "Fail when the committed file differs from the source.",
    },
    print: {
      type: "boolean" as const,
      description: "Print the JSON instead of writing a file.",
    },
  };

  get name(): string {
    return "schema";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await loadKerpaConfig(context);
    const source = await readSchemaFromSource(context, config.schema);
    const canonical = canonicalSchemaFile(source.schema);
    const output = String(args.output ?? config.schema?.json ?? DEFAULT_SCHEMA_JSON);

    if (args.print === true) {
      consola.log(canonical);
      return;
    }

    const absolute = resolve(context.root, output);
    if (args.check === true) {
      const existing = await readFile(absolute, "utf8").catch(() => null);
      if (existing === null) {
        throw new Error(`${output} is missing. Run \`kerpa db schema\` and commit it.`);
      }
      if (existing !== canonical) {
        throw new Error(
          `${output} is stale (source: ${source.source}). Run \`kerpa db schema\` and commit the result.`,
        );
      }
      consola.success(`${output} matches ${source.source} (${source.schema.fingerprint}).`);
      return;
    }

    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, canonical, "utf8");
    consola.success(
      `Wrote ${output} with ${source.schema.tables.length} tables (${source.schema.fingerprint}).`,
    );
  }
}

class DbCheckCommand extends BaseCommand {
  readonly description = "Compare the committed schema with the database or migrations.";

  readonly args = { schema: schemaArg };

  get name(): string {
    return "check";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await loadKerpaConfig(context);
    const committed = await readCommittedSchema(
      context,
      config.schema,
      typeof args.schema === "string" && args.schema !== "" ? args.schema : undefined,
    );

    if (committed === null) {
      throw new Error(
        `No committed schema found. Run \`kerpa db schema\` first, or set schema.json in kerpa.config.ts.`,
      );
    }

    const source = await readSchemaFromSource(context, config.schema);
    const differences = new SchemaDiffer(committed.schema).compare(source.schema);

    if (differences.length > 0) {
      for (const difference of differences) consola.log(`- ${difference.detail}`);
      throw new Error(
        `${differences.length} schema differences between ${committed.source} and ${source.source}.`,
      );
    }

    consola.success(
      `${committed.source} matches ${source.source} (${committed.schema.fingerprint}).`,
    );
  }
}

class DbMigrateCommand extends BaseCommand {
  readonly description = "Apply pending migrations to the local SQLite database.";

  get name(): string {
    return "migrate";
  }

  async run(context: ProjectContext) {
    const config = await loadKerpaConfig(context);
    const { openDatabase } = await import("@kerpa/backend/sqlite");
    const db = await openDatabase({
      root: context.root,
      file: config.db?.file,
      migrations: sqlSources(config),
      schemaFile: config.schema?.json,
    });
    db.close();
    consola.success(`Local database is up to date (${config.db?.file ?? ".kerpa/db.sqlite3"}).`);
  }
}

class DbDiffCommand extends BaseCommand {
  readonly description = "Write a migration from the committed schema to the source.";

  readonly args = {
    output: {
      type: "string" as const,
      description: "Write the migration here instead of printing it.",
    },
    check: {
      type: "boolean" as const,
      description: "Fail when the committed schema and the source differ.",
    },
    schema: schemaArg,
  };

  get name(): string {
    return "diff";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await loadKerpaConfig(context);
    const committed = await readCommittedSchema(
      context,
      config.schema,
      typeof args.schema === "string" && args.schema !== "" ? args.schema : undefined,
    );
    if (committed === null) {
      throw new Error("No committed schema found. Run `kerpa db schema` first.");
    }

    const source = await readSchemaFromSource(context, config.schema);
    const plan = SchemaMigration.plan(committed.schema, source.schema);

    if (args.check === true) {
      if (plan.steps.length > 0 || plan.warnings.length > 0) {
        for (const warning of plan.warnings) consola.warn(warning);
        throw new Error(
          `${plan.steps.length} migration steps are pending between ${committed.source} and ${source.source}.`,
        );
      }
      consola.success(`${committed.source} is up to date with ${source.source}.`);
      return;
    }

    const output = typeof args.output === "string" && args.output !== "" ? args.output : undefined;
    if (output === undefined) {
      consola.log(plan.sql);
      return;
    }

    const absolute = resolve(context.root, output);
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, plan.sql, "utf8");
    consola.success(`Wrote ${output} with ${plan.steps.length} steps.`);
    for (const warning of plan.warnings) consola.warn(warning);
  }
}

class DbSeedCommand extends BaseCommand {
  readonly description = "Apply seed SQL after migrations.";

  readonly args = {
    file: { type: "string" as const, description: "Use this SQLite database file." },
  };

  get name(): string {
    return "seed";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await loadKerpaConfig(context);
    const seeds = await readSqlFiles(context.root, config.db?.seeds ?? ["src/db/seeds"], {
      allowMissing: true,
      allowEmpty: true,
    });
    if (seeds.length === 0) {
      consola.info("No seed files found.");
      return;
    }

    const { openDatabase } = await import("@kerpa/backend/sqlite");
    const db = await openDatabase({
      root: context.root,
      file: typeof args.file === "string" && args.file !== "" ? args.file : config.db?.file,
      migrations: sqlSources(config),
      schemaFile: config.schema?.json,
    });
    try {
      for (const seed of seeds) {
        const result = await db.exec(seed.sql);
        if (!result.ok) throw new Error(`${seed.name}: ${result.problem.detail}`);
        consola.success(`Seeded ${seed.name}`);
      }
    } finally {
      db.close();
    }
  }
}

class DbStatusCommand extends BaseCommand {
  readonly description = "List applied migrations.";

  readonly args = {
    file: { type: "string" as const, description: "Use this SQLite database file." },
    json: { type: "boolean" as const, description: "Print JSON." },
  };

  get name(): string {
    return "status";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await loadKerpaConfig(context);
    const { openDatabase } = await import("@kerpa/backend/sqlite");
    const db = await openDatabase({
      root: context.root,
      file: typeof args.file === "string" && args.file !== "" ? args.file : config.db?.file,
      migrations: sqlSources(config),
      schemaFile: config.schema?.json,
    });
    try {
      const rows = await db.all<{ name: string; checksum: string; applied_at: number }>(
        'SELECT "name", "checksum", "applied_at" FROM "_kerpa_migrations" ORDER BY "name"',
      );
      if (!rows.ok) throw new Error(rows.problem.detail);
      if (args.json === true) {
        consola.log(JSON.stringify(rows.value, null, 2));
        return;
      }
      if (rows.value.length === 0) {
        consola.info("No migrations applied.");
        return;
      }
      for (const row of rows.value) {
        consola.log(`${row.name}  ${new Date(Number(row.applied_at)).toISOString()}`);
      }
    } finally {
      db.close();
    }
  }
}

class DbRelationsCommand extends BaseCommand {
  readonly description = "Print the foreign-key graph.";

  readonly args = {
    schema: schemaArg,
    json: { type: "boolean" as const, description: "Print the graph as JSON." },
  };

  get name(): string {
    return "relations";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await loadKerpaConfig(context);
    const { schema, source } = await loadSchema(context, config.schema, {
      json: typeof args.schema === "string" && args.schema !== "" ? args.schema : undefined,
    });

    const edges = new RelationGraph(schema).edges;

    if (args.json === true) {
      consola.log(JSON.stringify(edges, null, 2));
      return;
    }

    if (edges.length === 0) {
      consola.info(`No foreign keys in ${source}.`);
      return;
    }

    for (const edge of edges) {
      consola.log(
        `${edge.from}(${edge.columns.join(", ")}) -> ${edge.to}(${edge.toColumns.join(", ")})`,
      );
    }
  }
}

class DbVerifyCommand extends BaseCommand {
  readonly description = "Verify every generated file is fresh.";

  readonly args = { schema: schemaArg };

  get name(): string {
    return "verify";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    await checkGeneratedProject(context, { ...args, _: [] });
  }
}
