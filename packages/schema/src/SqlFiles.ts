import { readFile, readdir, stat } from "node:fs/promises";
import { basename, resolve } from "node:path";

export interface SqlFile {
  readonly name: string;
  readonly sql: string;
}

export interface ReadSqlFilesOptions {
  readonly allowMissing?: boolean;
  readonly allowEmpty?: boolean;
}

export async function readSqlFiles(
  root: string,
  entries: readonly string[],
  options: ReadSqlFilesOptions = {},
): Promise<SqlFile[]> {
  const files: string[] = [];

  for (const entry of entries) {
    const absolute = resolve(root, entry);
    const info = await stat(absolute).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT" && options.allowMissing) return null;
      throw error;
    });

    if (info === null) continue;
    if (info.isDirectory()) {
      const names = (await readdir(absolute))
        .filter((name) => name.endsWith(".sql"))
        .sort(compareCodePoints);
      if (names.length === 0 && !options.allowEmpty) {
        throw new Error(`Schema source directory ${entry} contains no .sql files.`);
      }
      files.push(...names.map((name) => resolve(absolute, name)));
    } else {
      files.push(absolute);
    }
  }

  const seen = new Set<string>();
  for (const file of files) {
    const name = basename(file);
    if (seen.has(name))
      throw new Error(`Schema source contains duplicate migration filename ${name}.`);
    seen.add(name);
  }

  return Promise.all(files.map(async (name) => ({ name, sql: await readFile(name, "utf8") })));
}

function compareCodePoints(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
