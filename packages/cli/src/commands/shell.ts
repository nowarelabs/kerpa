import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { consola } from "consola";

import { BaseCommand, type CommandArgs } from "../base.js";
import type { ProjectContext } from "../context.js";
import { loadKerpaConfig } from "../project-config.js";
import { CapnpGenerator } from "../shell/capnp-generator.js";
import { ShellDeclarationsGenerator } from "../shell/declarations-generator.js";
import {
  resolveProjectParts,
  resolveShellServerImport,
  resolveShellWorkerPath,
} from "../shell/resolve.js";
import { ShellWorkerGenerator } from "../shell/worker-generator.js";

export class ShellCommand extends BaseCommand {
  readonly description = "Generate the static asset worker and workerd.capnp from kerpa.config.ts.";

  readonly args = {
    check: {
      type: "boolean" as const,
      description: "Verify generated shell files are up to date without writing.",
      default: false,
    },
  };

  async run(context: ProjectContext, args: CommandArgs) {
    const config = await loadKerpaConfig(context);
    const parts = resolveProjectParts(context, config);

    const workerOut = resolveShellWorkerPath(context, config, parts);
    const workerCode = ShellWorkerGenerator.generate({
      projectName: context.name,
      config,
      hasClient: parts.hasClient,
      hasHtml: parts.hasHtml,
      hasCss: parts.hasCss,
      serverEntryImport: resolveShellServerImport(workerOut, parts.serverEntry),
    });

    const capnpCode = CapnpGenerator.generate({
      projectName: context.name,
      config,
      hasClient: parts.hasClient,
      hasHtml: parts.hasHtml,
      hasCss: parts.hasCss,
    });

    const declarations = ShellDeclarationsGenerator.generate({
      config,
      hasClient: parts.hasClient,
      hasHtml: parts.hasHtml,
      hasCss: parts.hasCss,
    });

    const targets = [
      { rel: workerOut, content: workerCode },
      { rel: "workerd.capnp", content: capnpCode },
      { rel: ShellDeclarationsGenerator.path, content: declarations },
    ];

    if (args.check) {
      let stale = 0;
      for (const target of targets) {
        const abs = context.path(target.rel);
        const current = context.has(target.rel) ? readFileSync(abs, "utf8") : undefined;
        if (current !== target.content) {
          consola.error(`${target.rel} is out of date.`);
          stale += 1;
        }
      }
      if (stale > 0) throw new Error(`${stale} shell file(s) out of date. Run \`kerpa shell\`.`);
      consola.success("Shell files are up to date.");
      return;
    }

    for (const target of targets) {
      const abs = context.path(target.rel);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, target.content);
      consola.success(`Wrote ${target.rel}`);
    }
  }
}
