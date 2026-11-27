// Run all structural and project-declared invariants via `@kerpa/testing`.
//
// Combines template graph validation, the no-innerHTML rule, generated-file
// freshness, workerd.capnp/Env binding checks, and any custom `verify.invariants`
// declared in `kerpa.config.ts`.

import {
  BindingCheck,
  FreshnessCheck,
  InvariantRunner,
  NoInnerHtmlCheck,
  TemplateGraphCheck,
  type Invariant,
} from "@kerpa/testing";
import { consola } from "consola";

import { BaseCommand } from "../base.js";
import type { ProjectContext } from "../context.js";
import { loadKerpaConfig } from "../project-config.js";
import { CapnpGenerator } from "../shell/capnp-generator.js";
import { resolveProjectParts } from "../shell/resolve.js";
import { ShellWorkerGenerator } from "../shell/worker-generator.js";

export class VerifyCommand extends BaseCommand {
  readonly description = "Run template graph, no-innerHTML, freshness, binding, and project invariants.";

  async run(context: ProjectContext) {
    const config = await loadKerpaConfig(context);
    const parts = resolveProjectParts(context, config);
    const verify = config.verify ?? {};

    const generatedFiles: Array<{ path: string; expected: string }> = [];
    if (config.shell?.out) {
      generatedFiles.push({
        path: config.shell.out,
        expected: ShellWorkerGenerator.generate({
          projectName: context.name,
          config,
          hasClient: parts.hasClient,
          hasHtml: parts.hasHtml,
          hasCss: parts.hasCss,
        }),
      });
    }
    if (config.shell && context.has("workerd.capnp")) {
      generatedFiles.push({
        path: "workerd.capnp",
        expected: CapnpGenerator.generate({
          projectName: context.name,
          config,
          hasClient: parts.hasClient,
          hasHtml: parts.hasHtml,
          hasCss: parts.hasCss,
        }),
      });
    }

    const expectedModules = ["server"];
    if (parts.hasClient) expectedModules.push("client.js");
    if (parts.hasHtml) expectedModules.push("index.html");
    if (parts.hasCss) expectedModules.push("tailwind.css");

    const invariants: Invariant[] = [
      new TemplateGraphCheck({
        allowOrphans: verify.allowOrphans,
      }),
      new NoInnerHtmlCheck({
        ignore: verify.allowInnerHtml,
      }),
      new FreshnessCheck({
        files: generatedFiles,
      }),
      new BindingCheck({
        serverEntry: parts.serverEntry,
        bindings: config.shell?.bindings,
        modules: config.shell ? expectedModules : undefined,
      }),
      ...(verify.invariants ?? []),
    ];

    consola.start("Running project invariants");
    const { ok, results } = await new InvariantRunner(invariants).runAll({ root: context.root });

    for (const result of results) {
      if (result.ok) {
        consola.success(`${result.name}: ${result.summary}`);
      } else {
        consola.error(`${result.name}: ${result.summary}`);
        for (const finding of result.findings) {
          const loc = finding.file
            ? `${finding.file}${finding.line ? `:${finding.line}${finding.column ? `:${finding.column}` : ""}` : ""}`
            : "";
          const code = finding.code ? `[${finding.code}] ` : "";
          consola.error(`  ${loc ? `${loc} ` : ""}${code}${finding.message}`);
        }
      }
    }

    if (!ok) {
      const failed = results.filter((r) => !r.ok).length;
      throw new Error(`${failed} invariant ${failed === 1 ? "check" : "checks"} failed.`);
    }

    consola.success("All invariants verified.");
  }
}
