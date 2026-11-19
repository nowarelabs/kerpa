// One Kerpa `.template.html` file.
//
// Conventions:
//  - A file holds exactly one `<template id="...">`.
//  - `id` names the custom element. The generated data type is the PascalCase
//    form of the id plus `Data` (`user-card` -> `UserCardData`).
//  - `data-slot="field"` marks a node whose text comes from the data object.
//    `data-slot="field:number"` and `data-slot="field:boolean"` narrow the
//    generated type; the default is `string`.
//  - `data-ref` stays a DOM lookup convention and does not affect the type.
//
// The class owns one responsibility: turn template text into the three shapes
// the rest of the package needs — a parsed model, a typed virtual module and
// re-indented markup.

import { HTMLTemplateElement, parseHTML } from "linkedom";

/** File extension handled by Kerpa's template tooling. */
export const TEMPLATE_EXTENSION = ".template.html";

const TEMPLATE_TAG_PATTERN = /<template\b/gi;
const TEMPLATE_TAG = "<template";
const TEMPLATE_SELECTOR = "template";
const SLOT_FIELD_PATTERN = /^[A-Za-z_$][\w$]*$/;
const SLOT_TYPES = new Set(["string", "number", "boolean"]);

/**
 * @typedef {object} TemplateDiagnostic
 * @property {string} messageText
 * @property {number} start
 * @property {number} length
 * @property {number} code
 *
 * @typedef {object} TemplateSlot
 * @property {string} name
 * @property {"string" | "number" | "boolean"} type
 *
 * @typedef {object} ParsedTemplate
 * @property {Template | undefined} template
 * @property {TemplateDiagnostic[]} diagnostics
 */

export class Template {
  /**
   * @param {import("linkedom").HTMLTemplateElement} element
   * @param {TemplateSlot[]} slots
   * @param {TemplateDiagnostic[]} diagnostics
   */
  constructor(element, slots, diagnostics) {
    this.element = element;
    this.slots = slots;
    this.diagnostics = diagnostics;
  }

  /**
   * Parse a template file. Structural problems are returned as diagnostics;
   * callers decide whether to fail or to keep going.
   *
   * @param {string} content
   * @returns {ParsedTemplate}
   */
  static parse(content) {
    const tagStarts = [...content.matchAll(TEMPLATE_TAG_PATTERN)].map((match) => match.index ?? 0);
    /** @type {TemplateDiagnostic[]} */
    const diagnostics = [];

    if (tagStarts.length === 0) {
      diagnostics.push(diagnostic("Expected a <template> element.", 0, 0, 1001));
      return { template: undefined, diagnostics };
    }

    if (tagStarts.length > 1) {
      diagnostics.push(
        diagnostic(
          "A template file must contain exactly one <template> element.",
          tagStarts[1],
          TEMPLATE_TAG.length,
          1002,
        ),
      );
    }

    /** @type {import("linkedom").HTMLTemplateElement | undefined} */
    let element;
    try {
      const { document } = parseHTML(content);
      const template = document.querySelector(TEMPLATE_SELECTOR);
      if (template instanceof HTMLTemplateElement) element = template;
    } catch {
      // linkedom is lenient; a parse failure adds no extra diagnostic on top
      // of the structural checks below.
    }

    if (!element) {
      diagnostics.push(diagnostic("Expected a <template> element.", 0, 0, 1001));
      return { template: undefined, diagnostics };
    }

    const id = element.id.trim();
    if (!id) {
      diagnostics.push(
        diagnostic(
          "The <template> element must have an id.",
          tagStarts[0],
          TEMPLATE_TAG.length,
          1003,
        ),
      );
    }

    const slots = readSlots(element, diagnostics);
    return { template: id ? new Template(element, slots, diagnostics) : undefined, diagnostics };
  }

  get id() {
    return this.element.id.trim();
  }

  /** `user-card` -> `UserCardData`. */
  get dataType() {
    const name = this.id
      .split(/[^A-Za-z0-9]+/)
      .filter(Boolean)
      .map((part) => part[0].toUpperCase() + part.slice(1))
      .join("");

    return `${name}Data`;
  }

  get html() {
    return this.element.outerHTML;
  }

  /** `data-page` is the explicit page override; the rest is convention. */
  get page() {
    return this.element.getAttribute("data-page")?.trim() || undefined;
  }

  /**
   * The TypeScript module TypeScript sees for this file.
   *
   * @returns {string}
   */
  moduleSource() {
    const fields = this.slots.map((slot) => `  ${slot.name}: ${slot.type};`).join("\n");
    const dataType = fields
      ? `export interface ${this.dataType} {\n${fields}\n}\n\n`
      : `export type ${this.dataType} = Record<never, never>;\n\n`;

    return [
      dataType.trimEnd(),
      "",
      `declare const template: HTMLTemplateElement & { readonly id: ${JSON.stringify(this.id)} };`,
      "export default template;",
      "",
    ].join("\n");
  }

  /**
   * The browser module the Vite plugin returns for this file. It reuses the
   * template already injected into the page and otherwise registers the parsed
   * element so `document.getElementById(id)` behaves the same way.
   *
   * @returns {string}
   */
  browserSource() {
    return [
      `const markup = ${JSON.stringify(this.html)};`,
      `const id = ${JSON.stringify(this.id)};`,
      "const existing = document.getElementById(id);",
      "const template =",
      "  existing instanceof HTMLTemplateElement",
      "    ? existing",
      "    : (() => {",
      '        const holder = document.createElement("div");',
      "        holder.innerHTML = markup;",
      "        return holder.firstElementChild;",
      "      })();",
      "if (!template.isConnected) {",
      "  (document.body ?? document.head).append(template);",
      "}",
      "export default template;",
      "",
    ].join("\n");
  }

  /**
   * Re-indent the markup so it can be dropped into a page at any depth. The
   * common indentation is removed first, so formatting never accumulates.
   *
   * @param {string} [indent]
   * @returns {string}
   */
  format(indent = "") {
    const lines = this.html.replace(/\r\n/g, "\n").split("\n");
    const common = commonIndent(lines);

    return lines.map((line) => (line.trim() ? indent + line.slice(common.length) : "")).join("\n");
  }
}

/** @param {import("linkedom").HTMLTemplateElement} element */
function readSlots(element, diagnostics) {
  /** @type {TemplateSlot[]} */
  const slots = [];
  const seen = new Set();

  for (const node of element.querySelectorAll("[data-slot]")) {
    const raw = node.getAttribute("data-slot")?.trim() ?? "";
    const [name, type = "string"] = raw.split(":").map((part) => part.trim());

    if (!SLOT_FIELD_PATTERN.test(name)) {
      diagnostics.push(
        diagnostic(`Invalid data-slot "${raw}": expected a field name.`, 0, 0, 1004),
      );
      continue;
    }

    if (!SLOT_TYPES.has(type)) {
      diagnostics.push(
        diagnostic(`Invalid data-slot type "${type}": use string, number or boolean.`, 0, 0, 1005),
      );
      continue;
    }

    if (seen.has(name)) {
      diagnostics.push(diagnostic(`Duplicate data-slot "${name}".`, 0, 0, 1006));
      continue;
    }

    seen.add(name);
    slots.push({ name, type: /** @type {TemplateSlot["type"]} */ (type) });
  }

  return slots;
}

/**
 * Longest common leading whitespace across non-empty lines.
 *
 * @param {string[]} lines
 */
function commonIndent(lines) {
  /** @type {string | undefined} */
  let common;
  for (const line of lines) {
    if (!line.trim()) continue;
    const indent = line.match(/^[ \t]*/)?.[0] ?? "";
    if (common === undefined) {
      common = indent;
      continue;
    }
    let shared = 0;
    while (shared < common.length && shared < indent.length && common[shared] === indent[shared]) {
      shared++;
    }
    common = common.slice(0, shared);
  }

  return common ?? "";
}

/**
 * @param {string} messageText
 * @param {number} start
 * @param {number} length
 * @param {number} code
 * @returns {TemplateDiagnostic}
 */
function diagnostic(messageText, start, length, code) {
  return { messageText, start, length, code };
}
