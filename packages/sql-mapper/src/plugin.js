import { readFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

import { SqlFile } from "./query.js";
import { DEFAULT_QUERIES_DIR, Queries } from "./queries.js";
import { DEFAULT_MIGRATIONS_DIR, DEFAULT_SCHEMA_FILE, SchemaContext } from "./schema.js";
import { runtimeSource } from "./typing.js";

const VIRTUAL_PREFIX = "\0kerpa-sql:";
const VIRTUAL_SUFFIX = ".js";

export class SqlPlugin {
  constructor(options = {}) {
    this.root = resolve(options.root ?? process.cwd());
    this.options = options;
    this.queries = null;
  }

  async refresh() {
    this.queries?.close();
    this.queries = await Queries.discover({
      root: this.root,
      queriesDir: this.options.queriesDir,
      migrationsDir: this.options.migrationsDir,
      schemaFile: this.options.schemaFile,
      sql: this.options.sql,
      database: this.options.database,
    });
    return this.queries;
  }

  async check() {
    const queries = await this.refresh();
    const diagnostics = queries.check();
    const errors = diagnostics.filter((item) => item.severity !== "warning");
    if (errors.length > 0) throw new Error(formatDiagnostics(errors, this.root));
    return diagnostics;
  }

  async runtimeFor(file) {
    const known = this.queries?.get(file);
    if (known) return runtimeSource(known);
    if (!this.queries?.context) {
      this.queries?.close();
      this.queries = new Queries(this.root, this.root, null);
      this.queries.context = await SchemaContext.load({
        root: this.root,
        migrationsDir: this.options.migrationsDir,
        schemaFile: this.options.schemaFile,
        sql: this.options.sql,
        database: this.options.database,
      });
    }
    const query = await SqlFile.parse(readFileSync(file, "utf8"), {
      fileName: file,
      schema: this.queries.context,
    });
    const errors = query.diagnostics.filter((item) => item.severity !== "warning");
    if (errors.length > 0) throw new Error(formatDiagnostics(errors, this.root));
    return runtimeSource(query);
  }

  relevant(file) {
    if (file.endsWith(".sql")) return true;
    const sources = this.options.sql ?? [this.options.migrationsDir ?? DEFAULT_MIGRATIONS_DIR];
    const schema = resolve(this.root, this.options.schemaFile ?? DEFAULT_SCHEMA_FILE);
    const database =
      this.options.database === undefined ? undefined : resolve(this.root, this.options.database);
    return (
      file === schema ||
      file === database ||
      sources.some((source) => {
        const path = resolve(this.root, source);
        return file === path || file.startsWith(`${path}${sep}`);
      })
    );
  }

  invalidate(server, file) {
    const id = `${VIRTUAL_PREFIX}${file}${VIRTUAL_SUFFIX}`;
    const module = server.moduleGraph.getModuleById(id);
    const invalidated = [];
    if (module) {
      server.moduleGraph.invalidateModule(module);
      invalidated.push(module);
    }
    if (!file.endsWith(".sql")) {
      for (const candidate of server.moduleGraph.idMap.values()) {
        if (candidate.id.startsWith(VIRTUAL_PREFIX)) {
          server.moduleGraph.invalidateModule(candidate);
          invalidated.push(candidate);
        }
      }
    }
    return invalidated;
  }
}

export function sqlQueries(options = {}) {
  const plugin = new SqlPlugin(options);
  return {
    name: "kerpa-sql",
    enforce: "pre",
    async buildStart() {
      const diagnostics = await plugin.check();
      for (const item of diagnostics) {
        if (item.severity === "warning") this.warn(formatDiagnostics([item], plugin.root));
      }
    },
    async configureServer(_server) {
      await plugin.check();
    },
    async handleHotUpdate(context) {
      if (!plugin.relevant(context.file)) return;
      await plugin.check();
      return plugin.invalidate(context.server, context.file);
    },
    resolveId(source, importer) {
      if (!source.endsWith(".sql")) return null;
      const file = source.startsWith("/")
        ? resolve(plugin.root, source.slice(1))
        : importer && !importer.startsWith("\0")
          ? resolve(dirname(importer), source)
          : resolve(plugin.root, source);
      const queriesDir = resolve(plugin.root, plugin.options.queriesDir ?? DEFAULT_QUERIES_DIR);
      return isWithin(file, queriesDir) ? `${VIRTUAL_PREFIX}${file}${VIRTUAL_SUFFIX}` : null;
    },
    async load(id) {
      if (!id.startsWith(VIRTUAL_PREFIX) || !id.endsWith(VIRTUAL_SUFFIX)) return null;
      const file = id.slice(VIRTUAL_PREFIX.length, -VIRTUAL_SUFFIX.length);
      return { code: await plugin.runtimeFor(file), map: null };
    },
  };
}

function isWithin(file, directory) {
  const path = relative(directory, file);
  return path !== "" && path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

export function formatDiagnostics(diagnostics, root = "") {
  return diagnostics
    .map((item) => {
      const file = root ? relative(root, item.file).split(sep).join("/") : item.file;
      return `${file}:${item.line ?? 1}:${item.column ?? 1} [${item.code}] ${item.messageText}`;
    })
    .join("\n");
}
