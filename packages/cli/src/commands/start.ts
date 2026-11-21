import { readFileSync } from "node:fs";

import { consola } from "consola";
import { pascalCase } from "scule";

import { BaseCommand, type CommandArgs } from "../base.js";
import type { ProjectContext } from "../context.js";
import { exit, Runner, waitForHttp } from "../runner.js";

/** Shared by `start` and `dev`, which differ only in what happens before it. */
export const portArg = {
  type: "string" as const,
  description: "Port to listen on.",
  default: process.env.PORT,
};

/**
 * The port a service listens on by default. It lives in `workerd.capnp`, so the
 * launcher, workerd and the CLI all read the same number.
 */
export function defaultPort(context: ProjectContext): string {
  if (!context.has("workerd.capnp")) return "3000";
  const capnp = readFileSync(context.path("workerd.capnp"), "utf8");
  return /address\s*=\s*"\*:(\d+)"/.exec(capnp)?.[1] ?? "3000";
}

export class StartCommand extends BaseCommand {
  readonly description = "Serve the built worker with workerd.";

  readonly args = { port: portArg };

  async run(context: ProjectContext, args: CommandArgs) {
    const port = String(args.port ?? defaultPort(context));
    const child = new Runner(context).start("workerd", [
      "serve",
      "workerd.capnp",
      "--socket-addr",
      `http=*:${port}`,
    ]);

    let stopped: number | undefined;
    const finished = exit(child).then((code) => (stopped = code));

    // A successful workerd start prints nothing, so wait for the port instead.
    await waitForHttp(`http://127.0.0.1:${port}/healthz`, () => stopped);
    consola.success(`Kerpa ${pascalCase(context.name)} -> http://localhost:${port}`);

    process.exitCode = await finished;
  }
}
