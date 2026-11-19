// The set of templates that belong to one Vite project.
//
// Discovery is the only filesystem concern in the package: walk the template
// directory once, parse every `.template.html`, and group the results by page.
// Everything downstream works with `Template` instances and `Map`s, never with
// paths or readdir results.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { Template, TEMPLATE_EXTENSION } from "./template.js";

const DEFAULT_TEMPLATES_DIR = "src";
const DEFAULT_PAGE = "src/index.html";
const PAGE_FILE = "index.html";
const SKIPPED_DIRECTORIES = new Set(["node_modules", "build", "dist", ".git"]);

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
    /** @type {Map<string, Template[]>} */
    this.byPage = new Map();
    /** @type {Map<string, string>} */
    this.byId = new Map();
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
    const { template, diagnostics } = Template.parse(readFileSync(file, "utf8"));

    if (diagnostics.length > 0 || !template) {
      throw new Error(`${file}: ${diagnostics.map((item) => item.messageText).join(" ")}`);
    }

    const previous = this.byId.get(template.id);
    if (previous) {
      throw new Error(`Duplicate template id "${template.id}" in ${file} and ${previous}`);
    }

    this.byId.set(template.id, file);
    const page = this.pageFor(file, template);
    const templates = this.byPage.get(page) ?? [];
    templates.push(template);
    this.byPage.set(page, templates);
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
