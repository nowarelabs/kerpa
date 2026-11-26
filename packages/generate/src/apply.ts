// Applies generated files to a project.
//
// `check` never writes; it reports what is missing or stale so CI can fail.
// `dryRun` reports what would change but also never writes. The default writes
// only files whose content actually differs.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import { GenerateError } from "./config.js";
import type { GeneratedFile } from "./types.js";

export type FileStatus = "missing" | "stale" | "unchanged" | "created" | "updated" | "skipped";

export interface FileReport {
  path: string;
  status: FileStatus;
}

export interface ApplyOptions {
  /** Absolute project root the generated paths are relative to. */
  root: string;
  /** Report only; fail when a generated file is missing or stale. */
  check?: boolean;
  /** Resolve statuses but do not touch the filesystem. */
  dryRun?: boolean;
}

export interface ApplyResult {
  root: string;
  files: GeneratedFile[];
  reports: FileReport[];
  written: string[];
  unchanged: string[];
  skipped: string[];
  missing: string[];
  stale: string[];
  /** False only in check mode when something is missing or stale. */
  ok: boolean;
}

export async function applyGenerated(
  files: GeneratedFile[],
  options: ApplyOptions,
): Promise<ApplyResult> {
  const root = resolve(options.root);
  const reports: FileReport[] = [];

  for (const file of files) {
    assertSafePath(file.path);
    const absolute = join(root, ...file.path.split("/"));

    let existing: string | null = null;
    try {
      existing = await readFile(absolute, "utf8");
    } catch (error) {
      if (errorCode(error) !== "ENOENT") throw error;
    }

    const status = decide(file, existing, options);
    if (!options.check && !options.dryRun && (status === "created" || status === "updated")) {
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
    root,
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

function decide(file: GeneratedFile, existing: string | null, options: ApplyOptions): FileStatus {
  if (existing === null) return options.check ? "missing" : "created";
  if (file.mode === "create") return "skipped";
  if (existing === file.content) return "unchanged";
  return options.check ? "stale" : "updated";
}

function assertSafePath(path: string): void {
  if (path.startsWith("/") || path.split("/").includes("..") || path.trim() === "") {
    throw new GenerateError(
      "UNSAFE_PATH",
      `Generated path ${JSON.stringify(path)} must stay inside the project root.`,
    );
  }
}

function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error
    ? String((error as { code: unknown }).code)
    : undefined;
}

/** A one-line-per-file summary, used by the CLI. */
export function formatReports(result: ApplyResult): string {
  return result.reports
    .filter((report) => report.status !== "unchanged" && report.status !== "skipped")
    .map((report) => `${report.status.padEnd(9)} ${report.path}`)
    .join("\n");
}
