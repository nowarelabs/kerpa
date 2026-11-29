// Template graph invariants backed by `@kerpa/content-mapper`.
//
// Validates:
// 1. All mapper diagnostics (1001-1014) across every discovered `.template.html`
// 2. Every referenced template (`data-item`, `static tag`, or template render call)
//    is defined
// 3. No orphan templates (unless listed in `allowOrphans`)
// 4. No inverted enabled-boolean bindings (e.g. `canSubmit:prop:disabled`)

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { Pages } from "@kerpa/content-mapper";

import type {
  Invariant,
  InvariantContext,
  InvariantFinding,
  InvariantResult,
} from "./invariant.js";

export interface TemplateGraphOptions {
  /** Subdirectory containing source files to scan for template references. Defaults to `src`. */
  srcDir?: string;
  /** Directory containing `.template.html` files. Defaults to the content mapper's `src`. */
  templatesDir?: string;
  /** HTML page used for templates without a nearer page. Defaults to `src/index.html`. */
  page?: string;
  /** Template IDs allowed to have no static references (e.g. root app shells). */
  allowOrphans?: string[];
  /** Set to false to skip orphan detection. Defaults to true. */
  checkOrphans?: boolean;
  /** Fail when the templates directory is missing instead of reporting nothing to check. */
  required?: boolean;
}

export class TemplateGraphCheck implements Invariant {
  readonly name = "template-graph";
  private readonly options: TemplateGraphOptions;

  constructor(options: TemplateGraphOptions = {}) {
    this.options = options;
  }

  run(context: InvariantContext): InvariantResult {
    const findings: InvariantFinding[] = [];
    const templatesDir = join(context.root, this.options.templatesDir ?? "src");

    if (!existsSync(templatesDir)) {
      if (this.options.required) {
        return {
          name: this.name,
          ok: false,
          summary: "Template directory not found",
          findings: [
            {
              code: "missing-templates-dir",
              message: `Template directory not found: ${templatesDir}.`,
            },
          ],
        };
      }

      return { name: this.name, ok: true, summary: "no templates to check", findings: [] };
    }

    const pages = Pages.discover({
      root: context.root,
      templatesDir: this.options.templatesDir,
      page: this.options.page,
    });
    const diagnostics = pages.check();

    for (const item of diagnostics) {
      findings.push({
        code: String(item.code),
        file: relative(context.root, item.file),
        line: item.line ?? 1,
        column: item.column ?? 1,
        message: item.messageText,
      });
    }

    const templates = pages.templates();
    const defined = new Set(templates.map((tpl) => tpl.id));
    const referenced = new Set<string>();

    // Collect `data-item` and inverted boolean bindings from template files.
    for (const tpl of templates) {
      for (const list of tpl.lists) {
        if (list.item) referenced.add(list.item);
      }
      if (tpl.html) {
        for (const match of tpl.html.matchAll(/data-bind="([^"]+)"/g)) {
          for (const part of match[1].split(",")) {
            const [field, op, arg] = part.trim().split(":");
            if (
              op === "prop" &&
              (arg === "disabled" || arg === "readonly" || arg === "required") &&
              /^(can|is|has|should|enable)/.test(field)
            ) {
              findings.push({
                code: "inverted-boolean-binding",
                message: `Template "${tpl.id}": enabled-boolean field "${field}" is bound directly to negative property "${arg}".`,
              });
            }
          }
        }
      }
    }

    // Scan source files for `static tag = "..."`, `data-item="..."`, and HTML custom element tags.
    const srcRoot = join(context.root, this.options.srcDir ?? "src");
    if (existsSync(srcRoot)) {
      for (const file of walkFiles(srcRoot)) {
        const content = readFileSync(file, "utf8");

        if (file.endsWith(".html")) {
          for (const match of content.matchAll(/<template[^>]*id="([^"]+)"/g)) {
            defined.add(match[1]);
          }
          for (const match of content.matchAll(/data-item="([^"]+)"/g)) {
            referenced.add(match[1]);
          }
          for (const id of defined) {
            if (content.includes(`<${id}`) && !content.includes(`<template id="${id}"`)) {
              referenced.add(id);
            }
          }
          continue;
        }

        if (!file.endsWith(".ts") && !file.endsWith(".js")) continue;

        for (const match of content.matchAll(/static\s+tag\s*=\s*['"]([^'"]+)['"]/g)) {
          referenced.add(match[1]);
        }
        for (const match of content.matchAll(
          /(?:render|list|useTemplate|table)\(\s*['"]([^'"]+)['"]|patchList\([^,]+,\s*['"]([^'"]+)['"]/g,
        )) {
          const id = match[1] ?? match[2];
          if (id && defined.has(id)) referenced.add(id);
        }
        for (const id of defined) {
          if (
            content.includes(`<${id}`) ||
            content.includes(`'${id}'`) ||
            content.includes(`"${id}"`)
          ) {
            referenced.add(id);
          }
        }
      }
    }

    for (const id of referenced) {
      if (!defined.has(id)) {
        findings.push({
          code: "undefined-template",
          message: `Referenced template "${id}" is not defined in any discovered template.`,
        });
      }
    }

    if (this.options.checkOrphans !== false && templates.length > 0) {
      const allowed = new Set(this.options.allowOrphans ?? []);
      for (const tpl of templates) {
        if (!referenced.has(tpl.id) && !allowed.has(tpl.id)) {
          findings.push({
            code: "orphan-template",
            message: `Template "${tpl.id}" is never referenced.`,
          });
        }
      }
    }

    return {
      name: this.name,
      ok: findings.length === 0,
      summary:
        findings.length === 0
          ? `${templates.length} templates verified`
          : `${findings.length} template graph ${findings.length === 1 ? "issue" : "issues"}`,
      findings,
    };
  }
}

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === "build") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else {
      out.push(full);
    }
  }
  return out;
}
