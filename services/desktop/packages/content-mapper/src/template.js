// One Kerpa `.template.html` file.
//
// Conventions:
//  - A file holds exactly one `<template id="...">`.
//  - `id` names the custom element. The generated data type is the PascalCase
//    form of the id plus `Data` (`user-card` -> `UserCardData`); refs are the
//    same name plus `Refs`.
//  - `data-slot="field"` declares text data; `:number` and `:boolean` narrow it.
//  - `data-ref="name"` declares a typed node lookup.
//  - `data-each="items"` declares a keyed collection; `data-item` names the
//    child template and `data-key` names the stable key on the child data.
//  - `data-bind` names fields from `*Data` only; the runtime applies it.
//
// The class owns one responsibility: turn template text into the model the rest
// of the package needs — parsed declarations, diagnostics and markup.

import { HTMLTemplateElement, parseHTML } from "linkedom";

import { domInterface, moduleSource, pascalCase } from "./typing.js";

/** File extension handled by Kerpa's template tooling. */
export const TEMPLATE_EXTENSION = ".template.html";

const TEMPLATE_TAG_PATTERN = /<template\b/gi;
const TEMPLATE_TAG = "<template";
const TEMPLATE_SELECTOR = "template";
const FIELD_PATTERN = /^[A-Za-z_$][\w$]*$/;
const REF_NAME_PATTERN = /^[A-Za-z_$][\w$-]*$/;
const SLOT_TYPES = new Set(["string", "number", "boolean"]);
const BINDING_OPERATIONS = new Set(["show", "attr", "prop", "class", "style", "html"]);
const DIRECTIVE_SELECTOR = "[data-slot], [data-ref], [data-each], [data-bind]";

/**
 * @typedef {object} TemplateDiagnostic
 * @property {string} messageText
 * @property {number} start
 * @property {number} length
 * @property {number} code
 * @property {number} [line] 1-based line, when the source is known
 * @property {number} [column] 1-based column, when the source is known
 *
 * @typedef {object} TemplateSlot
 * @property {string} name
 * @property {"string" | "number" | "boolean"} type
 *
 * @typedef {object} TemplateRef
 * @property {string} name
 * @property {string} tag
 * @property {string} type DOM interface
 *
 * @typedef {object} TemplateList
 * @property {string} name
 * @property {string} item Template id of the row
 * @property {string} [key] Stable key field on the child data
 *
 * @typedef {object} TemplateBinding
 * @property {string} name Field on `*Data`
 * @property {string} [operation] One of show/attr/prop/class/style/html
 * @property {string} [target] Attribute, property, class or style name
 *
 * @typedef {object} TemplateField
 * @property {string} name
 * @property {"slot" | "list"} kind
 * @property {"string" | "number" | "boolean"} [type]
 * @property {string} [item]
 * @property {string} [key]
 *
 * @typedef {object} ParsedTemplate
 * @property {Template | undefined} template
 * @property {TemplateDiagnostic[]} diagnostics
 *
 * @typedef {object} ParseOptions
 * @property {string} [fileName] Used for the filename/id check (`1007`).
 */

export class Template {
  /**
   * @param {import("linkedom").HTMLTemplateElement} element
   * @param {string} source
   * @param {{ slots: TemplateSlot[], refs: TemplateRef[], lists: TemplateList[], bindings: TemplateBinding[], fields: TemplateField[] }} model
   * @param {TemplateDiagnostic[]} diagnostics
   */
  constructor(element, source, model, diagnostics) {
    this.element = element;
    this.source = source;
    this.slots = model.slots;
    this.refs = model.refs;
    this.lists = model.lists;
    this.bindings = model.bindings;
    /** Every `*Data` field in document order. */
    this.fields = model.fields;
    this.diagnostics = diagnostics;
  }

  /**
   * Parse a template file. Structural problems are returned as diagnostics;
   * callers decide whether to fail or to keep going.
   *
   * @param {string} content
   * @param {ParseOptions} [options]
   * @returns {ParsedTemplate}
   */
  static parse(content, options = {}) {
    const tagStarts = [...content.matchAll(TEMPLATE_TAG_PATTERN)].map((match) => match.index ?? 0);
    /** @type {TemplateDiagnostic[]} */
    const diagnostics = [];

    if (tagStarts.length === 0) {
      diagnostics.push(diagnostic(content, "Expected a <template> element.", TEMPLATE_TAG, 1001));
      return { template: undefined, diagnostics };
    }

    if (tagStarts.length > 1) {
      diagnostics.push(
        diagnostic(
          content,
          "A template file must contain exactly one <template> element.",
          TEMPLATE_TAG,
          1002,
          tagStarts[1],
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
      diagnostics.push(diagnostic(content, "Expected a <template> element.", TEMPLATE_TAG, 1001));
      return { template: undefined, diagnostics };
    }

    const id = element.id.trim();
    if (!id) {
      diagnostics.push(
        diagnostic(content, "The <template> element must have an id.", TEMPLATE_TAG, 1003),
      );
      return { template: undefined, diagnostics };
    }

    if (options.fileName) {
      const expected = fileNameStem(options.fileName);
      if (expected && expected !== id) {
        diagnostics.push(
          diagnostic(
            content,
            `Template id "${id}" does not match filename "${expected}${TEMPLATE_EXTENSION}".`,
            `<template`,
            1007,
            tagStarts[0],
          ),
        );
      }
    }

    const model = readModel(element, content, diagnostics);
    return { template: new Template(element, content, model, diagnostics), diagnostics };
  }

  get id() {
    return this.element.id.trim();
  }

  /** `user-card` -> `UserCardData`. */
  get dataType() {
    return `${pascalCase(this.id)}Data`;
  }

  /** `user-card` -> `UserCardRefs`. */
  get refsType() {
    return `${pascalCase(this.id)}Refs`;
  }

  get html() {
    return this.element.outerHTML;
  }

  /** `data-page` is the explicit page override; the rest is convention. */
  get page() {
    return this.element.getAttribute("data-page")?.trim() || undefined;
  }

  /**
   * Field names declared on this template's `*Data`, used to validate
   * `data-bind` targets and child `data-key` values.
   *
   * @returns {Map<string, TemplateField>}
   */
  fieldMap() {
    return new Map(this.fields.map((field) => [field.name, field]));
  }

  /**
   * The TypeScript module TypeScript sees for this file.
   *
   * @param {{ importSpecifier?: (id: string) => string }} [options]
   * @returns {string}
   */
  moduleSource(options) {
    return moduleSource(this, options);
  }

  /**
   * The browser module the Vite plugin returns for this file. It reuses the
   * template already injected into the page and otherwise registers the parsed
   * element so `document.getElementById(id)` behaves the same way.
   *
   * @returns {string}
   */
  browserSource() {
    const lists = this.lists.map((list) => ({
      name: list.name,
      item: list.item,
      key: list.key ?? null,
    }));

    return [
      `const markup = ${JSON.stringify(this.html)};`,
      `const id = ${JSON.stringify(this.id)};`,
      `export const lists = ${JSON.stringify(lists)};`,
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
      this.createTemplateSource(),
      "",
    ].join("\n");
  }

  /**
   * The JavaScript source for the `createTemplate` factory that every browser
   * module exports. Callers can use this to verify the generated output without
   * parsing the full `browserSource()` string.
   *
   * @returns {string}
   */
  createTemplateSource() {
    return [
      "/**",
      " * Create the row element for a `data-each` list.",
      " *",
      " * Pass this factory to `BaseTemplate` so the runtime is not hardwired to the",
      " * global custom-element registry. Tests can substitute a stub; the browser",
      " * always reaches `document.createElement`.",
      " *",
      " * @param {string} tag",
      " * @returns {HTMLElement}",
      " */",
      "export function createTemplate(tag) {",
      "  return document.createElement(tag);",
      "}",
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
    // Serializers drop the first line's indentation but keep the rest, so the
    // template tag is already flush-left; dedent everything after it.
    const common = commonIndent(lines.slice(1));

    return lines
      .map((line, index) => {
        if (!line.trim()) return "";
        const body = index === 0 ? line.trimStart() : line.slice(common.length);
        return indent + body;
      })
      .join("\n");
  }
}

/**
 * Walk the template once and read every data directive in document order.
 *
 * @param {import("linkedom").HTMLTemplateElement} element
 * @param {string} content
 * @param {TemplateDiagnostic[]} diagnostics
 */
function readModel(element, content, diagnostics) {
  /** @type {TemplateSlot[]} */
  const slots = [];
  /** @type {TemplateRef[]} */
  const refs = [];
  /** @type {TemplateList[]} */
  const lists = [];
  /** @type {TemplateBinding[]} */
  const bindings = [];
  /** @type {TemplateField[]} */
  const fields = [];
  const declared = new Map();
  const refNames = new Set();

  for (const node of element.querySelectorAll(DIRECTIVE_SELECTOR)) {
    const tag = node.localName;
    const namespace = node.namespaceURI;

    if (node.hasAttribute("data-slot")) {
      const raw = node.getAttribute("data-slot")?.trim() ?? "";
      const parts = raw.split(":").map((part) => part.trim());
      const [name, type = "string"] = parts;
      const needle = `data-slot="${node.getAttribute("data-slot")}"`;

      if (!FIELD_PATTERN.test(name) || parts.length > 2) {
        diagnostics.push(
          diagnostic(
            content,
            `Invalid data-slot "${raw}": expected "field" or "field:type".`,
            needle,
            1010,
          ),
        );
      } else if (!SLOT_TYPES.has(type)) {
        diagnostics.push(
          diagnostic(
            content,
            `Invalid data-slot type "${type}": use string, number or boolean.`,
            needle,
            1005,
          ),
        );
      } else if (declared.has(name)) {
        diagnostics.push(diagnostic(content, `Duplicate data-slot "${name}".`, needle, 1004));
      } else {
        const slot = { name, type: /** @type {TemplateSlot["type"]} */ (type) };
        slots.push(slot);
        declared.set(name, { kind: "slot", type: slot.type });
        fields.push({ name, kind: "slot", type: slot.type });
      }
    }

    if (node.hasAttribute("data-ref")) {
      const raw = node.getAttribute("data-ref")?.trim() ?? "";
      const needle = `data-ref="${node.getAttribute("data-ref")}"`;

      if (!REF_NAME_PATTERN.test(raw)) {
        diagnostics.push(
          diagnostic(content, `Invalid data-ref "${raw}": expected a field name.`, needle, 1010),
        );
      } else if (refNames.has(raw)) {
        diagnostics.push(diagnostic(content, `Duplicate data-ref "${raw}".`, needle, 1012));
      } else {
        refNames.add(raw);
        refs.push({ name: raw, tag, type: domInterface(tag, namespace) });
      }
    }

    if (node.hasAttribute("data-each")) {
      const raw = node.getAttribute("data-each")?.trim() ?? "";
      const needle = `data-each="${node.getAttribute("data-each")}"`;
      const item = node.getAttribute("data-item")?.trim() ?? "";
      const key = node.getAttribute("data-key")?.trim() ?? "";
      const existing = declared.get(raw);

      if (!FIELD_PATTERN.test(raw)) {
        diagnostics.push(
          diagnostic(content, `Invalid data-each "${raw}": expected a field name.`, needle, 1010),
        );
      } else if (!item) {
        diagnostics.push(
          diagnostic(
            content,
            `data-each "${raw}" requires data-item with a full template id.`,
            needle,
            1014,
          ),
        );
      } else if (existing && (existing.kind !== "list" || existing.item !== item)) {
        diagnostics.push(
          diagnostic(content, `Duplicate data field "${raw}" with a different item.`, needle, 1004),
        );
      } else if (!existing) {
        if (!FIELD_PATTERN.test(key)) {
          diagnostics.push(
            diagnostic(
              content,
              `data-each "${raw}" requires data-key naming a field on ${pascalCase(item)}Data.`,
              needle,
              1011,
            ),
          );
        }

        const list = { name: raw, item, key: key || undefined };
        lists.push(list);
        declared.set(raw, { kind: "list", item });
        fields.push({ name: raw, kind: "list", item, key: key || undefined });
      }
    }
  }

  const fieldNames = new Set(fields.map((field) => field.name));
  for (const node of element.querySelectorAll("[data-bind]")) {
    const raw = node.getAttribute("data-bind")?.trim() ?? "";
    const needle = `data-bind="${node.getAttribute("data-bind")}"`;

    for (const part of raw.split(",")) {
      const binding = parseBinding(part);
      if (!binding) continue;

      if (binding.operation && !BINDING_OPERATIONS.has(binding.operation)) {
        diagnostics.push(
          diagnostic(content, `Unknown data-bind operation "${binding.operation}".`, needle, 1013),
        );
        continue;
      }

      if (
        binding.operation &&
        binding.operation !== "show" &&
        binding.operation !== "html" &&
        !binding.target
      ) {
        diagnostics.push(
          diagnostic(
            content,
            `data-bind "${binding.operation}" requires a target, e.g. "${binding.name}:${binding.operation}:name".`,
            needle,
            1013,
          ),
        );
        continue;
      }

      if (!fieldNames.has(binding.name)) {
        diagnostics.push(
          diagnostic(
            content,
            `data-bind target "${binding.name}" is not declared by data-slot or data-each.`,
            needle,
            1013,
          ),
        );
        continue;
      }

      bindings.push(binding);
    }
  }

  return { slots, refs, lists, bindings, fields };
}

/**
 * `qty:show` -> `{ name: "qty", operation: "show" }`.
 * Returns `undefined` for an empty segment.
 *
 * @param {string} part
 * @returns {TemplateBinding | undefined}
 */
export function parseBinding(part) {
  const segments = part
    .trim()
    .split(":")
    .map((segment) => segment.trim())
    .filter(Boolean);
  if (segments.length === 0) return undefined;

  const [name, operation, target] = segments;
  /** @type {TemplateBinding} */
  const binding = { name };
  if (operation) binding.operation = /** @type {TemplateBinding["operation"]} */ (operation);
  if (target) binding.target = target;
  return binding;
}

/**
 * Locate the first occurrence of `needle` in `source` and return LSP
 * coordinates for it.
 *
 * @param {string} source
 * @param {string} needle
 * @param {number} [from]
 */
export function locate(source, needle, from = 0) {
  const start = needle ? source.indexOf(needle, from) : -1;
  const offset = start === -1 ? 0 : start;
  const before = source.slice(0, offset).replace(/\r\n/g, "\n");
  const lines = before.split("\n");

  return {
    start: offset,
    length: start === -1 ? 0 : needle.length,
    line: lines.length,
    column: lines[lines.length - 1].length + 1,
  };
}

/**
 * @param {string} fileName
 * @returns {string}
 */
export function fileNameStem(fileName) {
  const name = fileName.split(/[\\/]/).pop() ?? "";
  return name.endsWith(TEMPLATE_EXTENSION)
    ? name.slice(0, -TEMPLATE_EXTENSION.length)
    : name.replace(/\.html$/, "");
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
 * @param {string} source
 * @param {string} messageText
 * @param {string} needle
 * @param {number} code
 * @param {number} [from]
 * @returns {TemplateDiagnostic}
 */
function diagnostic(source, messageText, needle, code, from = 0) {
  return { messageText, ...locate(source, needle, from), code };
}
