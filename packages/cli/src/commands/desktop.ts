import { DesktopRunner, type DesktopConfig } from "@kerpa/desktop";
import { consola } from "consola";
import { pascalCase } from "scule";

import { BaseCommand, type CommandArgs } from "../base.js";
import type { ProjectContext } from "../context.js";
import { loadKerpaConfig } from "../project-config.js";

function resolveDesktopConfig(context: ProjectContext, configured?: DesktopConfig): DesktopConfig {
  const shortName = context.name.replace(/^@[^/]+\//, "");
  return {
    productName: configured?.productName ?? pascalCase(shortName),
    packageName: configured?.packageName,
    identifier: configured?.identifier ?? `dev.kerpa.${shortName.replace(/[^a-zA-Z0-9]/g, "")}`,
    ...configured,
  };
}

class DesktopInitCommand extends BaseCommand {
  readonly description = "Scaffold a Tauri v2 desktop shell from kerpa.config.ts.";

  readonly args = {
    force: {
      type: "boolean" as const,
      description: "Replace generated files that already exist.",
      default: false,
    },
  };

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await loadKerpaConfig(context);
    const runner = new DesktopRunner(context.root, resolveDesktopConfig(context, config.desktop));
    const files = runner.init({ force: args.force === true });
    for (const file of files) {
      consola.success(`Wrote ${file}`);
    }
  }
}

class DesktopDevCommand extends BaseCommand {
  readonly description = "Launch the Tauri desktop shell in dev mode.";

  async run(context: ProjectContext) {
    const config = await loadKerpaConfig(context);
    const desktopConfig = resolveDesktopConfig(context, config.desktop);
    const runner = new DesktopRunner(context.root, desktopConfig);
    const code = await runner.dev();
    if (code !== 0) process.exitCode = code;
  }
}

class DesktopBuildCommand extends BaseCommand {
  readonly description = "Package the Tauri desktop application for distribution.";

  readonly args = {
    target: {
      type: "string" as const,
      description: "Rust target triple.",
    },
    bundles: {
      type: "string" as const,
      description: "Comma-separated bundle formats (e.g. dmg,app).",
    },
    debug: {
      type: "boolean" as const,
      description: "Build with debug symbols.",
      default: false,
    },
  };

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await loadKerpaConfig(context);
    const runner = new DesktopRunner(context.root, resolveDesktopConfig(context, config.desktop));
    const code = await runner.package({
      target: typeof args.target === "string" ? args.target : undefined,
      bundles: typeof args.bundles === "string" ? args.bundles : undefined,
      debug: args.debug === true,
    });
    if (code !== 0) process.exitCode = code;
  }
}

export class DesktopCommand extends BaseCommand {
  readonly description = "Scaffold, run, and package a Tauri desktop shell.";

  readonly subcommands = [
    new DesktopInitCommand(),
    new DesktopDevCommand(),
    new DesktopBuildCommand(),
  ];

  async run(_context: ProjectContext, args: CommandArgs) {
    if (args._.length > 0) return;
    consola.info("usage: kerpa desktop <init|dev|build>");
  }
}
