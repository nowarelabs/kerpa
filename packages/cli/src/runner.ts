// Running the tools a project needs.
//
// Kerpa never re-implements a tool. A command says *what* to run, this file
// says *how*: prefer the project's own copy in `node_modules/.bin` so the CLI
// and the project cannot disagree about versions, then the copies Vite+ ships
// for the project but keeps off its PATH, and finally `PATH` itself, which is
// how `workerd` arrives from the dev shell.

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { consola } from "consola";
import { parseJSON } from "confbox";

import type { ProjectContext } from "./context.js";

const require = createRequire(import.meta.url);

export class Runner {
  constructor(private readonly context: ProjectContext) {}

  /** Run a tool to completion. Fails the command when the tool fails. */
  async exec(name: string, args: string[] = [], env?: Record<string, string>): Promise<void> {
    const code = await exit(this.start(name, args, env));
    if (code !== 0) throw new Error(`${name} exited with code ${code}`);
  }

  /** Start a long-lived tool and hand the process back to the caller. */
  start(
    name: string,
    args: string[] = [],
    env?: Record<string, string>,
  ): ChildProcess {
    const bin = this.context.bin(name) ?? shippedTool(name) ?? name;
    const child = spawn(bin, args, {
      cwd: this.context.root,
      stdio: "inherit",
      env: env ? { ...process.env, ...env } : process.env,
    });
    child.once("error", (error) => consola.error(`Cannot run ${name}: ${error.message}`));
    return child;
  }
}

/** The exit code of a child, resolving `1` when it cannot be started at all. */
export function exit(child: ChildProcess): Promise<number> {
  return new Promise((resolve) => {
    child.once("error", () => resolve(1));
    child.once("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
}

/**
 * The executable `command` declares, taken from Vite+'s own copy of the
 * `name` package. Tools such as the formatter and the linter ship inside Vite+
 * at the versions the project builds with, and are not linked into the
 * project's `node_modules/.bin`.
 *
 * `command` defaults to `name` because packages usually name their executable
 * after themselves, but not always: `oxlint-tsgolint` declares `tsgolint`.
 */
export function shippedTool(name: string, command: string = name): string | undefined {
  const root = shippedPackage(name);
  if (!root) return undefined;

  const manifest = parseJSON(readFileSync(join(root, "package.json"), "utf8")) as {
    bin?: string | Record<string, string>;
  };
  const declared = typeof manifest.bin === "string" ? manifest.bin : manifest.bin?.[command];
  if (!declared) return undefined;

  const file = join(root, declared);
  return existsSync(file) ? file : undefined;
}

/**
 * The environment a Vite+ tool needs before it will read `vite.config.ts`.
 *
 * Vite+ ships its tools next to a loader for its config file, and they only use
 * that loader when Vite+ says it started them: `VP_VERSION` picks Vite+'s loader
 * over the tool's own, and `VP_RESOLVING_CONFIG_METADATA` tells the loader it is
 * being read for a single field, so a `lazyPlugins` entry stays unloaded.
 * Without the pair, `oxfmt` formats with its defaults and ignores `fmt`.
 */
export function vitePlusEnv(): Record<string, string> | undefined {
  try {
    const manifest = parseJSON(readFileSync(require.resolve("vite-plus/package.json"), "utf8")) as {
      version?: string;
    };
    return manifest.version
      ? { VP_VERSION: manifest.version, VP_RESOLVING_CONFIG_METADATA: "1" }
      : undefined;
  } catch {
    return undefined;
  }
}

/** Where Vite+ keeps a package, or `undefined` when it does not ship one. */
function shippedPackage(name: string): string | undefined {
  try {
    const vitePlus = dirname(require.resolve("vite-plus/package.json"));
    return dirname(require.resolve(`${name}/package.json`, { paths: [vitePlus] }));
  } catch {
    return undefined;
  }
}

/**
 * Wait until `url` answers. A server that dies first is reported through
 * `stopped`, because a successful `workerd` start prints nothing to wait for.
 */
export async function waitForHttp(url: string, stopped: () => number | undefined): Promise<void> {
  for (;;) {
    const code = stopped();
    if (code !== undefined) throw new Error(`Stopped with code ${code} before ${url} answered.`);

    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // Not listening yet.
    }

    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
