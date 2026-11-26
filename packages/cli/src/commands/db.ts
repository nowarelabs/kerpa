import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { consola } from "consola";
import { diffSchemas, type Schema } from "@kerpa/schema";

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

const schemaArg = {
  type: "string" as const,
  description: "Use this committed schema.json.",
};

export class DbCommand extends BaseCommand {
  readonly description = "Inspect, write and verify the schema.";

  readonly subcommands = [
    new DbSchemaCommand(),
    new DbCheckCommand(),
    new DbRelationsCommand(),
    new DbVerifyCommand(),
  ];

  async run(_context: ProjectContext, args: CommandArgs) {
    if (args._.length > 0) return;
    consola.info("usage: kerpa db <schema|check|relations|verify>");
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
    const differences = diffSchemas(committed.schema, source.schema);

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

    const edges = edgesOf(schema);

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

interface Edge {
  from: string;
  columns: string[];
  to: string;
  toColumns: string[];
}

function edgesOf(schema: Schema): Edge[] {
  const edges: Edge[] = [];
  for (const table of schema.tables) {
    for (const foreignKey of table.foreignKeys) {
      edges.push({
        from: table.name,
        columns: [...foreignKey.columns],
        to: foreignKey.table,
        toColumns: [...foreignKey.toColumns],
      });
    }
  }
  return edges.sort(
    (a, b) =>
      a.from.localeCompare(b.from) ||
      a.columns.join("\u0000").localeCompare(b.columns.join("\u0000")) ||
      a.to.localeCompare(b.to),
  );
}
