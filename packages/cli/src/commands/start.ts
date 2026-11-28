import { readFileSync } from "node:fs";

import { consola } from "consola";
import { pascalCase } from "scule";

import { BaseCommand, type CommandArgs } from "../base.js";
import type { ProjectContext } from "../context.js";
import { loadKerpaConfig } from "../project-config.js";
import { exit, Runner, waitForHttp } from "../runner.js";

/** Shared by `start` and `dev`, which differ only in what happens before it. */
export const portArg = {
  type: "string" as const,
  description: "Port to listen on.",
  default: process.env.PORT,
};

/**
 * The port a service listens on by default. Checks `kerpa.config.ts`, then
 * `workerd.capnp`, then falls back to `3000`.
 */
export function defaultPort(context: ProjectContext, configuredPort?: number): string {
  if (configuredPort !== undefined) return String(configuredPort);
  if (!context.has("workerd.capnp")) return "3000";
  const capnp = readFileSync(context.path("workerd.capnp"), "utf8");
  return /address\s*=\s*"\*:(\d+)"/.exec(capnp)?.[1] ?? "3000";
}

export class StartCommand extends BaseCommand {
  readonly description = "Serve the built worker with workerd.";

  readonly args = {
    port: portArg,
    capnp: {
      type: "string" as const,
      description: "workerd configuration file. Defaults to workerd.capnp.",
      default: "workerd.capnp",
    },
  };

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await loadKerpaConfig(context);
    const port = String(args.port ?? defaultPort(context, config.shell?.port));
    const healthPath = config.shell?.healthPath ?? "/healthz";
    const capnpFile = typeof args.capnp === "string" ? args.capnp : "workerd.capnp";

    const child = new Runner(context).start("workerd", [
      "serve",
      capnpFile,
      "--socket-addr",
      `http=*:${port}`,
    ]);

    let stopped: number | undefined;
    const finished = exit(child).then((code) => (stopped = code));

    // A successful workerd start prints nothing, so wait for the port instead.
    await waitForHttp(`http://127.0.0.1:${port}${healthPath}`, () => stopped);
    consola.success(`Kerpa ${pascalCase(context.name)} -> http://localhost:${port}`);

    process.exitCode = await finished;
  }
}
