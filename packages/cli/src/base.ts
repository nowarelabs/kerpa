// The one class every Kerpa command extends.
//
// A command declares a description and its arguments, then implements `run`.
// Everything else - argv parsing, `--help`, `--version`, error reporting - is
// citty's job, and citty only needs a plain object. `toCitty` is the single
// adapter between the two, so no command file imports citty itself and every
// command gets the same behaviour for free.

import { defineCommand, type ArgsDef, type CommandDef } from "citty";
import { consola } from "consola";
import { kebabCase } from "scule";

import { ProjectContext } from "./context.js";

export interface CommandArgs {
  _: string[];
  [name: string]: string | number | boolean | string[] | undefined;
}

/** Where commands find their project, loaded once per directory. */
const contexts = new Map<string, ProjectContext>();

export function loadContext(root?: string): ProjectContext {
  const key = root ?? process.cwd();
  const known = contexts.get(key);
  if (known) return known;

  const context = ProjectContext.load(key);
  contexts.set(key, context);
  return context;
}

export abstract class BaseCommand {
  /** One line, shown in `kerpa --help`. */
  abstract readonly description: string;

  /** Flags and positionals, straight through to citty. */
  readonly args: ArgsDef = {};

  /** Nested commands, for a command that groups related work. */
  readonly subcommands: BaseCommand[] = [];

  /** `BuildCommand` becomes `kerpa build`. */
  get name(): string {
    return kebabCase(this.constructor.name.replace(/Command$/, ""));
  }

  abstract run(context: ProjectContext, args: CommandArgs): Promise<void>;

  /** The citty command for this one, carrying its own argument definitions. */
  toCitty(): CommandDef<any> {
    return defineCommand({
      meta: { name: this.name, description: this.description },
      args: {
        ...this.args,
        root: {
          type: "string",
          alias: "C",
          description: "Project root, defaults to the current directory.",
        },
      },
      subCommands:
        this.subcommands.length === 0
          ? undefined
          : Object.fromEntries(
              this.subcommands.map((command) => [command.name, command.toCitty()]),
            ),
      run: async ({ args }) => {
        const context = loadContext(args.root);
        try {
          return await this.run(context, args as unknown as CommandArgs);
        } catch (error) {
          // A build that fails is a failure of the project, not of the CLI, so
          // it gets one line and an exit code rather than a stack trace.
          consola.error(error instanceof Error ? error.message : String(error));
          process.exitCode = 1;
        }
      },
    });
  }
}
