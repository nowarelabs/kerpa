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
import { Formatter } from "../quality/formatter.js";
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
    new GenerateUseCaseCommand(),
    new GenerateMutationCommand(),
    new GenerateCellCommand(),
    new GenerateValidationCommand(),
    new GenerateDatasetCommand(),
    new GenerateSyncCommand(),
    new GenerateScreenCommand(),
    new GenerateAdminCommand(),
    new GenerateOpsCommand(),
    new GeneratePwaCommand(),
    new GenerateI18nCommand(),
    new GenerateRouterCommand(),
    new GenerateTestsCommand(),
    new GenerateDeployCommand(),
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

class GenerateMutationCommand extends BaseCommand {
  readonly description = "Scaffold a mutation with an authorization hook.";

  readonly args = {
    name: nameArg,
    "dry-run": dryRunArg,
    schema: schemaArg,
  };

  get name(): string {
    return "mutation";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const name = String(args.name ?? "");
    if (name === "") throw new Error("Usage: kerpa generate mutation <name>");

    const config = await projectConfig(context, args);
    await applyFiles(context, ProjectBuilder.mutation(config, name), args);
  }
}

class GenerateValidationCommand extends BaseCommand {
  readonly description = "Generate schema-derived validators.";

  readonly args = { check: checkArg, "dry-run": dryRunArg, schema: schemaArg };

  get name(): string {
    return "validation";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await projectConfig(context, args);
    await applyFiles(context, ProjectBuilder.validation(config), args);
  }
}

class GenerateDatasetCommand extends BaseCommand {
  readonly description = "Generate server read models and client loaders.";

  readonly args = { check: checkArg, "dry-run": dryRunArg, schema: schemaArg };

  get name(): string {
    return "dataset";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await projectConfig(context, args);
    await applyFiles(context, ProjectBuilder.datasets(config), args);
  }
}

class GenerateSyncCommand extends BaseCommand {
  readonly description = "Generate the outbox sync cell and tables.";

  readonly args = { check: checkArg, "dry-run": dryRunArg, schema: schemaArg };

  get name(): string {
    return "sync";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await projectConfig(context, args);
    await applyFiles(context, ProjectBuilder.sync(config), args);
  }
}

class GenerateScreenCommand extends BaseCommand {
  readonly description = "Scaffold a CRUD screen for one table.";

  readonly args = {
    table: {
      type: "positional" as const,
      description: "Table name.",
      required: true,
    },
    "dry-run": dryRunArg,
    schema: schemaArg,
  };

  get name(): string {
    return "screen";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const table = String(args.table ?? "");
    if (table === "") throw new Error("Usage: kerpa generate screen <table>");

    const config = await projectConfig(context, args);
    await applyFiles(context, ProjectBuilder.screen(config, table), args);
  }
}

class GenerateAdminCommand extends BaseCommand {
  readonly description = "Scaffold a CRUD screen for every table.";

  readonly args = { "dry-run": dryRunArg, schema: schemaArg };

  get name(): string {
    return "admin";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await projectConfig(context, args);
    await applyFiles(context, ProjectBuilder.screens(config, true), args);
  }
}

class GenerateOpsCommand extends BaseCommand {
  readonly description = "Scaffold the operational screens (migrations, sync, backups, errors).";

  readonly args = { "dry-run": dryRunArg, schema: schemaArg };

  get name(): string {
    return "ops";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await projectConfig(context, args);
    await applyFiles(context, ProjectBuilder.opsScreens(config), args);
  }
}

class GeneratePwaCommand extends BaseCommand {
  readonly description = "Generate the offline service worker and web app manifest.";

  readonly args = { "dry-run": dryRunArg, schema: schemaArg };

  get name(): string {
    return "pwa";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await projectConfig(context, args);
    await applyFiles(context, ProjectBuilder.pwa(config), args);
  }
}

class GenerateI18nCommand extends BaseCommand {
  readonly description = "Scaffold internationalization message catalogs.";

  readonly args = { "dry-run": dryRunArg, schema: schemaArg };

  get name(): string {
    return "i18n";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await projectConfig(context, args);
    await applyFiles(context, ProjectBuilder.i18n(config), args);
  }
}

class GenerateRouterCommand extends BaseCommand {
  readonly description = "Generate the client path router.";

  readonly args = { check: checkArg, "dry-run": dryRunArg, schema: schemaArg };

  get name(): string {
    return "router";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await projectConfig(context, args);
    await applyFiles(context, ProjectBuilder.router(config), args);
  }
}

class GenerateTestsCommand extends BaseCommand {
  readonly description = "Generate test scaffolds.";

  readonly args = { "dry-run": dryRunArg, schema: schemaArg };

  get name(): string {
    return "tests";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await projectConfig(context, args);
    await applyFiles(context, ProjectBuilder.tests(config), args);
  }
}

class GenerateDeployCommand extends BaseCommand {
  readonly description = "Generate deployment recipes.";

  readonly args = { "dry-run": dryRunArg, schema: schemaArg };

  get name(): string {
    return "deploy";
  }

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await projectConfig(context, args);
    await applyFiles(context, ProjectBuilder.deployment(config), args);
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
  const formatted = files.map((file) => ({
    ...file,
    content: Formatter.format(file.content, file.path, context.root),
  }));
  const result = await new GeneratedWriter(context.root, { check, dryRun }).apply(formatted);

  const details = GeneratedWriter.format(result);
  if (details !== "") consola.log(details);

  if (check) {
    if (!result.ok) {
      throw new Error(
        `${result.missing.length} generated files are missing and ${result.stale.length} are stale. Run \`kerpa generate\`.`,
      );
    }
    consola.success(`All ${formatted.length} generated files are fresh.`);
    return;
  }

  if (dryRun) {
    consola.info(`Dry run: ${result.written.length} of ${formatted.length} files would change.`);
    return;
  }

  if (result.written.length === 0) {
    consola.info(`${formatted.length} generated files are already up to date.`);
    return;
  }

  consola.success(
    `${result.written.length} generated files updated${result.skipped.length > 0 ? ` (${result.skipped.length} created-once files left alone)` : ""}.`,
  );
}
