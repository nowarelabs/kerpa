// Run all structural and project-declared invariants via `@kerpa/testing`.

import {
  BindingCheck,
  CellExportCheck,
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
import { Formatter } from "../quality/formatter.js";
import { readCommittedSchema } from "../schema-source.js";
import { CapnpGenerator } from "../shell/capnp-generator.js";
import { ShellDeclarationsGenerator } from "../shell/declarations-generator.js";
import {
  resolveProjectParts,
  resolveShellServerImport,
  resolveShellWorkerPath,
} from "../shell/resolve.js";
import { assetModuleName, ShellWorkerGenerator } from "../shell/worker-generator.js";
import { checkGeneratedProject } from "./generate.js";
import { checkSqlDiagnostics, discoverSql } from "../sql.js";

export class VerifyCommand extends BaseCommand {
  readonly description =
    "Run template graph, no-innerHTML, freshness, binding, and project invariants.";

  async run(context: ProjectContext) {
    const config = await loadKerpaConfig(context);
    const parts = resolveProjectParts(context, config);
    const verify = config.verify ?? {};
    const shellConfigured = config.shell !== undefined;
    const workerOut = resolveShellWorkerPath(context, config, parts);

    const queries = await discoverSql(context, config);
    try {
      checkSqlDiagnostics(context, queries.check());
    } finally {
      queries.close();
    }

    const committedSchema = await readCommittedSchema(context, config.schema);
    if (config.schema || committedSchema) await checkGeneratedProject(context);

    const generatedFiles: Array<{ path: string; expected: string }> = [];
    if (shellConfigured) {
      generatedFiles.push({
        path: workerOut,
        expected: Formatter.format(
          ShellWorkerGenerator.generate({
            projectName: context.name,
            config,
            hasClient: parts.hasClient,
            hasHtml: parts.hasHtml,
            hasCss: parts.hasCss,
            serverEntryImport: resolveShellServerImport(workerOut, parts.serverEntry),
          }),
          workerOut,
          context.root,
        ),
      });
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
      generatedFiles.push({
        path: ShellDeclarationsGenerator.path,
        expected: Formatter.format(
          ShellDeclarationsGenerator.generate({
            config,
            hasClient: parts.hasClient,
            hasHtml: parts.hasHtml,
            hasCss: parts.hasCss,
          }),
          ShellDeclarationsGenerator.path,
          context.root,
        ),
      });
    }

    const expectedModules = [
      "server",
      ...(parts.hasClient ? ["client.js"] : []),
      ...(parts.hasHtml ? ["index.html"] : []),
      ...(parts.hasCss ? ["tailwind.css"] : []),
      ...(config.shell?.assets ?? []).map((asset) => assetModuleName(asset.path)),
    ];
    const expectedBindings = [
      ...(config.shell?.bindings ?? []).map((binding) => ({ name: binding.name })),
      ...(config.shell?.cells ?? []).map((cell) => ({
        name: cell.bindingName ?? cell.className,
      })),
    ];
    const workerEntry = shellConfigured ? workerOut : parts.serverEntry;
    const cellsDir = config.generate?.layout?.cellsDir ?? "src/cells";

    const invariants: Invariant[] = [
      new TemplateGraphCheck({
        allowOrphans: verify.allowOrphans,
        templatesDir: parts.templatesDir,
        page: parts.htmlFile,
        required: config.client?.templatesDir !== undefined,
      }),
      new NoInnerHtmlCheck({
        ignore: verify.allowInnerHtml,
      }),
      new FreshnessCheck({
        templatesDir: parts.templatesDir,
        page: parts.htmlFile,
        files: generatedFiles,
      }),
      new BindingCheck({
        serverEntry: workerEntry,
        bindings: shellConfigured ? expectedBindings : undefined,
        modules: shellConfigured ? expectedModules : undefined,
      }),
      new CellExportCheck({
        cellsDir,
        workerEntry,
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
      const failed = results.filter((result) => !result.ok).length;
      throw new Error(`${failed} invariant ${failed === 1 ? "check" : "checks"} failed.`);
    }

    consola.success("All invariants verified.");
  }
}
