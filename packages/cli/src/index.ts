// The Kerpa command line.
//
// Every command is a class in `commands/`, and this file is the only place
// that knows the whole list. Adding a command is one line here plus the file
// that describes it.

import { readFileSync } from "node:fs";

import { defineCommand, runMain } from "citty";
import { parseJSON } from "confbox";

import { BaseCommand } from "./base.js";
import { BuildCommand } from "./commands/build.js";
import { CheckCommand } from "./commands/check.js";
import { ClientCommand } from "./commands/client.js";
import { CreateCommand } from "./commands/create.js";
import { CssCommand } from "./commands/css.js";
import { DbCommand } from "./commands/db.js";
import { DesktopCommand } from "./commands/desktop.js";
import { DevCommand } from "./commands/dev.js";
import { DocsCommand } from "./commands/docs.js";
import { FmtCommand } from "./commands/fmt.js";
import { GenerateCommand } from "./commands/generate.js";
import { LintCommand } from "./commands/lint.js";
import { ServerCommand } from "./commands/server.js";
import { ShellCommand } from "./commands/shell.js";
import { StartCommand } from "./commands/start.js";
import { TypecheckCommand } from "./commands/typecheck.js";
import { TypesCommand } from "./commands/types.js";
import { VerifyCommand } from "./commands/verify.js";

/** Listed in the order `kerpa --help` shows them: whole, then part, then check. */
const commands: BaseCommand[] = [
  new CreateCommand(),
  new BuildCommand(),
  new DevCommand(),
  new StartCommand(),
  new ShellCommand(),
  new TypesCommand(),
  new DocsCommand(),
  new ClientCommand(),
  new ServerCommand(),
  new CssCommand(),
  new DbCommand(),
  new DesktopCommand(),
  new GenerateCommand(),
  new CheckCommand(),
  new VerifyCommand(),
  new FmtCommand(),
  new LintCommand(),
  new TypecheckCommand(),
];

/** This package's version, read from the manifest next to the built files. */
const manifest = parseJSON(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  version: string;
};

const version: string = manifest.version;

export async function main(): Promise<void> {
  const root = defineCommand({
    meta: {
      name: "kerpa",
      description: "Build, check and run a Kerpa project.",
      version,
    },
    subCommands: Object.fromEntries(commands.map((command) => [command.name, command.toCitty()])),
  });

  await runMain(root);
}
