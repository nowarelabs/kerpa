import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

import { SqlFile } from "./query.js";
import { DEFAULT_MIGRATIONS_DIR, DEFAULT_SCHEMA_FILE, SchemaContext } from "./schema.js";
import { queryTypeName } from "./typing.js";

export const DEFAULT_QUERIES_DIR = "src/db/queries";
const SKIPPED_DIRECTORIES = new Set(["node_modules", "build", "dist", ".git", ".kerpa"]);

export class Queries {
  constructor(root, queriesDir, context, diagnostics = []) {
    this.root = root;
    this.queriesDir = queriesDir;
    this.context = context;
    this.byFile = new Map();
    this.localDiagnostics = diagnostics;
  }

  static async discover(options = {}) {
    const root = resolve(options.root ?? process.cwd());
    const queriesDir = resolve(root, options.queriesDir ?? DEFAULT_QUERIES_DIR);
    const queries = new Queries(root, queriesDir, null);
    if (!existsSync(queriesDir)) return queries;

    try {
      queries.context = await SchemaContext.load({
        root,
        migrationsDir: options.migrationsDir,
        schemaFile: options.schemaFile,
        sql: options.sql,
        database: options.database,
      });
    } catch (error) {
      queries.localDiagnostics.push({
        file: join(root, options.migrationsDir ?? DEFAULT_MIGRATIONS_DIR),
        start: 0,
        length: 1,
        line: 1,
        column: 1,
        code: 2005,
        severity: "error",
        messageText: `Could not load the SQL schema: ${error instanceof Error ? error.message : String(error)}`,
      });
    }

    for (const file of sqlFiles(queriesDir)) {
      const query = await SqlFile.parse(readFileSync(file, "utf8"), {
        fileName: file,
        typeName: queryTypeName(file, queriesDir),
        schema: queries.context,
      });
      queries.byFile.set(file, query);
      queries.localDiagnostics.push(...query.diagnostics);
    }

    return queries;
  }

  queries() {
    return [...this.byFile.values()].sort((left, right) => compare(left.fileName, right.fileName));
  }

  get(fileName) {
    return this.byFile.get(resolve(this.root, fileName));
  }

  check() {
    const diagnostics = [...this.localDiagnostics];
    const names = new Map();
    for (const query of this.queries()) {
      const name = queryTypeName(query.fileName, this.queriesDir);
      const previous = names.get(name);
      if (previous) {
        diagnostics.push({
          file: query.fileName,
          start: 0,
          length: 1,
          line: 1,
          column: 1,
          code: 2006,
          severity: "error",
          messageText: `Query type name "${name}" is already used by ${previous.fileName}.`,
        });
      } else {
        names.set(name, query);
      }
    }
    return diagnostics.sort(
      (left, right) =>
        compare(left.file, right.file) ||
        left.start - right.start ||
        left.code - right.code ||
        compare(left.messageText, right.messageText),
    );
  }

  close() {
    this.context?.close();
    this.context = null;
  }
}

function sqlFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name)) files.push(...sqlFiles(path));
    } else if (entry.isFile() && entry.name.endsWith(".sql")) {
      files.push(path);
    }
  }
  return files.sort(compare);
}

function compare(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}
