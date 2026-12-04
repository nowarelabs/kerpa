import { consola } from "consola";

import {
  GeneratedWriter,
  ProjectBuilder,
  type GenerateConfig,
  type GeneratedFile,
} from "@kerpa/generate";

import { BaseCommand, type CommandArgs } from "../base.js";
import type { ProjectContext } from "../context.js";
import { loadKerpaConfig } from "../project-config.js";
import { discoverQueries } from "../query-source.js";
import { loadSchema } from "../schema-source.js";

const checkArg = {
  type: "boolean" as const,
  description: "Fail when a generated file is missing or stale.",
};

const dryRunArg = {
  type: "boolean" as const,
  description: "Report what would change without writing.",
};

const schemaArg = {
  type: "string" as const,
  description: "Read this committed schema.json instead of the configured one.",
};

const nameArg = {
  type: "positional" as const,
  description: "Name to scaffold.",
  required: true,
};

/** The whole project. Also what `kerpa generate` with no subcommand runs. */
export class GenerateCommand extends BaseCommand {
  readonly description = "Generate committed files from the schema.";

  readonly args = { check: checkArg, "dry-run": dryRunArg, schema: schemaArg };

  readonly subcommands = [
    new GenerateTableCommand(),
    new GenerateUseCasesCommand(),
    new GenerateCapabilitiesCommand(),
    new GenerateUseCaseCommand(),
    new GenerateCellCommand(),
    new GenerateServerCommand(),
  ];

  async run(context: ProjectContext, args: CommandArgs) {
    // citty runs the parent `run` after a subcommand. Nothing to do here then.
    if (args._.length > 0) return;

    const config = await projectConfig(context, args);
    await applyFiles(context, ProjectBuilder.build(config), args);
  }
}

class GenerateTableCommand extends BaseCommand {
  readonly description = "Generate one table vertical.";

  readonly args = {
    name: {
      type: "positional" as const,
      description: "Table name, as it appears in the schema.",
      required: true,
    },
    check: checkArg,
    "dry-run": dryRunArg,
    schema: schemaArg,
  };

  get name(): string {
    return "table";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const table = String(args.name ?? "");
    if (table === "") throw new Error("Usage: kerpa generate table <name>");

    const config = await projectConfig(context, args);
    await applyFiles(context, ProjectBuilder.table(config, table), args);
  }
}

class GenerateUseCasesCommand extends BaseCommand {
  readonly description = "Generate use cases for every typed SQL query.";

  readonly args = { check: checkArg, "dry-run": dryRunArg, schema: schemaArg };

  get name(): string {
    return "usecases";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await projectConfig(context, args);
    await applyFiles(context, ProjectBuilder.queryUseCases(config), args);
  }
}

class GenerateCapabilitiesCommand extends BaseCommand {
  readonly description = "Generate capability use cases and their RPC adapters.";

  readonly args = { check: checkArg, "dry-run": dryRunArg, schema: schemaArg };

  get name(): string {
    return "capabilities";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await projectConfig(context, args);
    await applyFiles(context, ProjectBuilder.capabilityUseCases(config), args);
  }
}

class GenerateUseCaseCommand extends BaseCommand {
  readonly description = "Scaffold a use case and its adapter.";

  readonly args = {
    name: nameArg,
    "dry-run": dryRunArg,
    schema: schemaArg,
  };

  get name(): string {
    return "usecase";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const name = String(args.name ?? "");
    if (name === "") throw new Error("Usage: kerpa generate usecase <name>");

    const config = await projectConfig(context, args);
    await applyFiles(context, ProjectBuilder.useCase(config, name), args);
  }
}

class GenerateServerCommand extends BaseCommand {
  readonly description = "Scaffold the Worker entry that serves the RPC API.";

  readonly args = {
    "dry-run": dryRunArg,
    schema: schemaArg,
  };

  get name(): string {
    return "server";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await projectConfig(context, args);
    await applyFiles(context, ProjectBuilder.server(config), args);
  }
}

class GenerateCellCommand extends BaseCommand {
  readonly description = "Scaffold a scheduling or transport cell.";

  readonly args = {
    name: nameArg,
    "dry-run": dryRunArg,
    schema: schemaArg,
  };

  get name(): string {
    return "cell";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const name = String(args.name ?? "");
    if (name === "") throw new Error("Usage: kerpa generate cell <name>");

    const config = await projectConfig(context, args);
    await applyFiles(context, ProjectBuilder.cell(config, name), args);
  }
}

/** Used by `kerpa db verify` and `kerpa check` to prove generated files are fresh. */
export async function checkGeneratedProject(
  context: ProjectContext,
  args: CommandArgs = { _: [] },
): Promise<void> {
  const config = await projectConfig(context, args);
  await applyFiles(context, ProjectBuilder.build(config), { ...args, _: [], check: true });
}

async function projectConfig(context: ProjectContext, args: CommandArgs): Promise<GenerateConfig> {
  const file = await loadKerpaConfig(context);
  const committed = await loadSchema(context, file.schema, {
    json: typeof args.schema === "string" && args.schema !== "" ? args.schema : undefined,
  });
  const queries = await discoverQueries(context, file);

  return { ...file.generate, schema: committed.schema, queries };
}

async function applyFiles(
  context: ProjectContext,
  files: GeneratedFile[],
  args: CommandArgs,
): Promise<void> {
  const check = args.check === true;
  const dryRun = args["dry-run"] === true;
  const result = await new GeneratedWriter(context.root, { check, dryRun }).apply(files);

  const details = GeneratedWriter.format(result);
  if (details !== "") consola.log(details);

  if (check) {
    if (!result.ok) {
      throw new Error(
        `${result.missing.length} generated files are missing and ${result.stale.length} are stale. Run \`kerpa generate\`.`,
      );
    }
    consola.success(`All ${files.length} generated files are fresh.`);
    return;
  }

  if (dryRun) {
    consola.info(`Dry run: ${result.written.length} of ${files.length} files would change.`);
    return;
  }

  if (result.written.length === 0) {
    consola.info(`${files.length} generated files are already up to date.`);
    return;
  }

  consola.success(
    `${result.written.length} generated files updated${result.skipped.length > 0 ? ` (${result.skipped.length} created-once files left alone)` : ""}.`,
  );
}
