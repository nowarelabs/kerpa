// The set of templates that belong to one Vite project.
//
// Discovery is the only filesystem concern in the package: walk the template
// directory once, parse every `.template.html`, and group the results by page.
// Everything downstream works with `Template` instances and `Map`s, never with
// paths or readdir results.
//
// `check()` is the single validation pass. It combines the per-file diagnostics
// that parsing produced with the cross-file rules that need the whole set:
// duplicate ids (`1006`), filename/id mismatch (`1007`), list cycles (`1008`),
// invalid keys (`1011`) and unresolved `data-item` ids (`1014`).

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

import { fileNameStem, locate, Template, TEMPLATE_EXTENSION } from "./template.js";

const DEFAULT_TEMPLATES_DIR = "src";
const DEFAULT_PAGE = "src/index.html";
const PAGE_FILE = "index.html";
const SKIPPED_DIRECTORIES = new Set(["node_modules", "build", "dist", ".git"]);

/**
 * @typedef {import("./template.js").TemplateDiagnostic & { file: string }} FileDiagnostic
 */

export class Pages {
  /**
   * @param {string} root
   * @param {string} templatesDir
   * @param {string} fallbackPage
   */
  constructor(root, templatesDir, fallbackPage) {
    this.root = root;
    this.templatesDir = templatesDir;
    this.fallbackPage = fallbackPage;
    /** @type {Map<string, Template[]>} page file -> templates */
    this.byPage = new Map();
    /** @type {Map<string, string>} template id -> file */
    this.byId = new Map();
    /** @type {Map<string, Template>} template id -> parsed template */
    this.byTemplateId = new Map();
    /** Per-file diagnostics produced while parsing. @type {FileDiagnostic[]} */
    this.localDiagnostics = [];
  }

  /**
   * @param {{ root?: string, templatesDir?: string, page?: string }} [options]
   * @returns {Pages}
   */
  static discover(options = {}) {
    const root = resolve(options.root ?? process.cwd());
    const pages = new Pages(
      root,
      resolve(root, options.templatesDir ?? DEFAULT_TEMPLATES_DIR),
      resolve(root, options.page ?? DEFAULT_PAGE),
    );

    for (const file of templateFiles(pages.templatesDir)) pages.add(file);
    return pages;
  }

  get size() {
    return this.byPage.size;
  }

  /** @param {string} page */
  templatesFor(page) {
    return this.byPage.get(page);
  }

  /** Every template, in discovery order. */
  templates() {
    return [...this.byPage.values()].flat();
  }

  /** Page paths in discovery order. */
  pagePaths() {
    return [...this.byPage.keys()];
  }

  /**
   * Well-indented `<template>` blocks for a page, in discovery order.
   *
   * @param {string} page
   * @param {string} [indent]
   */
  markupFor(page, indent = "") {
    const templates = this.byPage.get(page);
    if (!templates) return "";
    return templates.map((template) => template.format(indent)).join("\n\n");
  }

  /** @param {string} file */
  add(file) {
    const source = readFileSync(file, "utf8");
    const { template, diagnostics } = Template.parse(source);
    this.localDiagnostics.push(...diagnostics.map((item) => ({ ...item, file })));

    if (!template) return;

    const previous = this.byId.get(template.id);
    if (previous) {
      this.localDiagnostics.push({
        ...diagnosticAt(source, `Duplicate template id "${template.id}".`, `<template`),
        file,
        code: 1006,
      });
      return;
    }

    this.byId.set(template.id, file);
    this.byTemplateId.set(template.id, template);
    const page = this.pageFor(file, template);
    const templates = this.byPage.get(page) ?? [];
    templates.push(template);
    this.byPage.set(page, templates);
  }

  /**
   * An import specifier for `id`, relative to the file that references it.
   *
   * @param {string} fromFile
   * @returns {(id: string) => string}
   */
  specifierFor(fromFile) {
    return (id) => {
      const target = this.byId.get(id);
      if (!target) return `./${id}${TEMPLATE_EXTENSION}`;
      return importSpecifier(dirname(fromFile), target);
    };
  }

  /**
   * Every diagnostic for the discovered set, in file order.
   *
   * @returns {FileDiagnostic[]}
   */
  check() {
    /** @type {FileDiagnostic[]} */
    const diagnostics = [...this.localDiagnostics];

    for (const [id, template] of this.byTemplateId) {
      const file = this.byId.get(id);
      if (!file) continue;

      const expected = fileNameStem(file);
      if (expected !== id) {
        diagnostics.push({
          ...diagnosticAt(
            template.source,
            `Template id "${id}" does not match filename "${expected}${TEMPLATE_EXTENSION}".`,
            "<template",
          ),
          file,
          code: 1007,
        });
      }

      for (const list of template.lists) {
        const childId = list.item;
        const child = this.byTemplateId.get(childId);

        if (!child) {
          diagnostics.push({
            ...diagnosticAt(
              template.source,
              `data-item "${childId}" does not resolve to a discovered template.`,
              `data-each="${list.name}"`,
            ),
            file,
            code: 1014,
          });
          continue;
        }

        if (list.key && !child.fieldMap().has(list.key)) {
          diagnostics.push({
            ...diagnosticAt(
              template.source,
              `data-key "${list.key}" is not a field on ${child.dataType}.`,
              `data-each="${list.name}"`,
            ),
            file,
            code: 1011,
          });
        }
      }
    }

    diagnostics.push(...this.cycles());
    return sortDiagnostics(diagnostics);
  }

  /** Cyclic `data-each` / `data-item` graphs, reported once per participant. */
  cycles() {
    /** @type {FileDiagnostic[]} */
    const diagnostics = [];
    const reported = new Set();

    for (const id of this.byTemplateId.keys()) {
      /** @type {string[]} */
      const path = [];

      /** @param {string} current */
      const visit = (current) => {
        const start = path.indexOf(current);
        if (start !== -1) {
          const cycle = [...path.slice(start), current];
          for (const member of cycle.slice(0, -1)) {
            if (reported.has(member)) continue;
            reported.add(member);

            const template = this.byTemplateId.get(member);
            const file = this.byId.get(member);
            if (!template || !file) continue;

            diagnostics.push({
              ...diagnosticAt(
                template.source,
                `Circular data-item import: ${cycle.join(" -> ")}.`,
                "<template",
              ),
              file,
              code: 1008,
            });
          }
          return;
        }

        path.push(current);
        const template = this.byTemplateId.get(current);
        for (const list of template?.lists ?? []) {
          if (this.byTemplateId.has(list.item)) visit(list.item);
        }
        path.pop();
      };

      visit(id);
    }

    return diagnostics;
  }

  /**
   * @param {string} file
   * @param {Template} template
   * @returns {string}
   */
  pageFor(file, template) {
    if (template.page) return resolve(this.root, template.page);

    /** @type {string} */
    let dir = dirname(file);
    for (;;) {
      const candidate = join(dir, PAGE_FILE);
      if (existsSync(candidate)) return candidate;
      if (dir === this.root) break;

      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }

    return this.fallbackPage;
  }
}

/**
 * An import specifier for `target` from `fromDir`, always relative.
 *
 * @param {string} fromDir
 * @param {string} target
 * @returns {string}
 */
export function importSpecifier(fromDir, target) {
  const path = relative(fromDir, target).split(sep).join("/");
  return path.startsWith(".") ? path : `./${path}`;
}

/**
 * Find a template file by id, starting at `fromDir` and walking up. Used by the
 * content mapper, which sees one file and no project discovery.
 *
 * @param {string} id
 * @param {string} fromDir
 * @returns {string | undefined}
 */
export function findTemplate(id, fromDir) {
  const name = `${id}${TEMPLATE_EXTENSION}`;
  /** @type {string} */
  let dir = resolve(fromDir);

  for (;;) {
    const candidate = join(dir, name);
    if (existsSync(candidate)) return candidate;

    const nested = findFile(dir, name);
    if (nested) return nested;

    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/**
 * @param {string} dir
 * @param {string} name
 * @returns {string | undefined}
 */
function findFile(dir, name) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return undefined;
  }

  /** @type {string[]} */
  const directories = [];
  for (const entry of entries) {
    if (entry.name === name) return join(dir, entry.name);
    if (
      entry.isDirectory() &&
      !SKIPPED_DIRECTORIES.has(entry.name) &&
      !entry.name.startsWith(".")
    ) {
      directories.push(join(dir, entry.name));
    }
  }

  for (const nested of directories) {
    const found = findFile(nested, name);
    if (found) return found;
  }

  return undefined;
}

/** @param {string} dir @returns {string[]} */
function templateFiles(dir) {
  if (!existsSync(dir)) {
    throw new Error(`Template directory not found: ${dir}`);
  }

  /** @type {string[]} */
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;

    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name)) files.push(...templateFiles(path));
    } else if (entry.isFile() && entry.name.endsWith(TEMPLATE_EXTENSION)) {
      files.push(path);
    }
  }

  return files;
}

/**
 * @param {string} source
 * @param {string} messageText
 * @param {string} needle
 */
function diagnosticAt(source, messageText, needle) {
  return { messageText, ...locate(source, needle) };
}

/** @param {FileDiagnostic[]} diagnostics */
function sortDiagnostics(diagnostics) {
  return [...diagnostics].sort(
    (a, b) =>
      a.file.localeCompare(b.file) ||
      (a.start ?? 0) - (b.start ?? 0) ||
      a.code - b.code ||
      a.messageText.localeCompare(b.messageText),
  );
}
