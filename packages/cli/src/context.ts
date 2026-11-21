// Everything a command needs to know about the project it is working on.
//
// Only one file decides it: `package.json` names the project and marks the
// directory as one Kerpa can work on. Anything else a command needs is read on
// demand through `config()`, which parses JSON and JSONC with confbox because
// project config files are allowed to carry comments.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { parseJSONC } from "confbox";

export class ProjectContext {
  readonly root: string;
  readonly name: string;

  private constructor(root: string, name: string) {
    this.root = root;
    this.name = name;
  }

  static load(root: string): ProjectContext {
    const resolved = resolve(root);
    const manifest = parse(resolve(resolved, "package.json"));

    if (!manifest) {
      throw new Error(`${resolved} is not a Kerpa project: no package.json.`);
    }

    return new ProjectContext(
      resolved,
      typeof manifest.name === "string" ? manifest.name : resolved,
    );
  }

  /** An absolute path inside the project. */
  path(...parts: string[]): string {
    return join(this.root, ...parts);
  }

  has(...parts: string[]): boolean {
    return existsSync(this.path(...parts));
  }

  /** A config file from the project, parsed, or `undefined` when absent. */
  config<T = Record<string, any>>(...parts: string[]): T | undefined {
    return parse(this.path(...parts)) as T | undefined;
  }

  /**
   * The project's own copy of an executable, or `undefined` when the project
   * does not have one and the name has to be found on `PATH` instead.
   */
  bin(name: string): string | undefined {
    let dir = this.root;

    for (;;) {
      const candidate = join(dir, "node_modules", ".bin", name);
      if (existsSync(candidate)) return candidate;

      const parent = dirname(dir);
      if (parent === dir) return undefined;
      dir = parent;
    }
  }
}

/** Parsed JSON or JSONC, or `undefined` when the file does not exist. */
function parse(file: string): any {
  if (!existsSync(file)) return undefined;
  return parseJSONC(readFileSync(file, "utf8"));
}
