// Applies generated files to a project.
//
// `check` never writes; it reports what is missing or stale so CI can fail.
// `dryRun` reports what would change but also never writes. The default writes
// only files whose content actually differs, and never overwrites a
// `mode: "create"` file.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import { GenerateError } from "./GenerateError.js";
import type { ApplyOptions, ApplyResult, FileReport, FileStatus, GeneratedFile } from "./types.js";

export class GeneratedWriter {
  private readonly root: string;

  constructor(
    root: string,
    private readonly options: ApplyOptions = {},
  ) {
    this.root = resolve(root);
  }

  async apply(files: GeneratedFile[]): Promise<ApplyResult> {
    const reports: FileReport[] = [];

    for (const file of files) {
      GeneratedWriter.assertSafePath(file.path);
      const absolute = join(this.root, ...file.path.split("/"));
      const existing = await this.read(absolute);
      const status = this.decide(file, existing);

      if (
        !this.options.check &&
        !this.options.dryRun &&
        (status === "created" || status === "updated")
      ) {
        await mkdir(dirname(absolute), { recursive: true });
        await writeFile(absolute, file.content, "utf8");
      }

      reports.push({ path: file.path, status });
    }

    const withStatus = (status: FileStatus) =>
      reports.filter((report) => report.status === status).map((report) => report.path);

    const missing = withStatus("missing");
    const stale = withStatus("stale");

    return {
      root: this.root,
      files,
      reports,
      written: [...withStatus("created"), ...withStatus("updated")].sort(),
      unchanged: withStatus("unchanged"),
      skipped: withStatus("skipped"),
      missing,
      stale,
      ok: missing.length === 0 && stale.length === 0,
    };
  }

  /** A one-line-per-file summary, used by the CLI. */
  static format(result: ApplyResult): string {
    return result.reports
      .filter((report) => report.status !== "unchanged" && report.status !== "skipped")
      .map((report) => `${report.status.padEnd(9)} ${report.path}`)
      .join("\n");
  }

  private async read(absolute: string): Promise<string | null> {
    try {
      return await readFile(absolute, "utf8");
    } catch (error) {
      if (GeneratedWriter.errorCode(error) !== "ENOENT") throw error;
      return null;
    }
  }

  private decide(file: GeneratedFile, existing: string | null): FileStatus {
    if (existing === null) return this.options.check ? "missing" : "created";
    if (file.mode === "create") return "skipped";
    if (existing === file.content) return "unchanged";
    return this.options.check ? "stale" : "updated";
  }

  private static assertSafePath(path: string): void {
    if (path.startsWith("/") || path.split("/").includes("..") || path.trim() === "") {
      throw new GenerateError(
        "UNSAFE_PATH",
        `Generated path ${JSON.stringify(path)} must stay inside the project root.`,
      );
    }
  }

  private static errorCode(error: unknown): string | undefined {
    return typeof error === "object" && error !== null && "code" in error
      ? String((error as { code: unknown }).code)
      : undefined;
  }
}
