// Split one document into a page and its `<template>` files.
//
// This is the phase-0 extractor: it turns a single-file corpus (Mocho's
// `src/index.html`, 134 templates in 1,900 lines) into the layout Kerpa expects
// — one template per file, with the page keeping everything else byte-for-byte.
//
// Extraction is text-based on purpose. Re-serializing the document through a
// parser would rewrite attributes, void tags and whitespace, which makes the
// migration diff unreadable. Only the template ranges are removed.

import { Template } from "./template.js";

/**
 * @typedef {object} ExtractedTemplate
 * @property {string} id
 * @property {string} markup
 *
 * @typedef {object} Extraction
 * @property {ExtractedTemplate[]} templates
 * @property {string} page Markup with every `<template>` block removed
 * @property {string[]} diagnostics
 */

/**
 * @param {string} html
 * @returns {Extraction}
 */
export function extract(html) {
  /** @type {ExtractedTemplate[]} */
  const templates = [];
  /** @type {string[]} */
  const diagnostics = [];

  /** @type {{ start: number, end: number }[]} */
  const ranges = templateRanges(html);

  for (const range of ranges) {
    const block = html.slice(range.start, range.end);
    const { template, diagnostics: parsed } = Template.parse(block);
    // Extraction only cares about structural problems: a legacy corpus has
    // data-bind targets without data-slot declarations until it is migrated.
    const structural = parsed.filter((item) => item.code >= 1001 && item.code <= 1003);

    if (!template) {
      diagnostics.push(...structural.map((item) => item.messageText));
      continue;
    }

    templates.push({ id: template.id, markup: template.format("") });
    diagnostics.push(...structural.map((item) => `${template.id}: ${item.messageText}`));
  }

  return { templates, page: collapseBlankLines(strip(html, ranges)), diagnostics };
}

/**
 * Source ranges covering each `<template>` block, including nested templates.
 *
 * @param {string} source
 * @returns {{ start: number, end: number }[]}
 */
export function templateRanges(source) {
  /** @type {{ start: number, end: number }[]} */
  const ranges = [];
  let index = 0;

  for (;;) {
    index = source.indexOf("<template", index);
    if (index === -1) break;
    if (/[\w-]/.test(source[index + 9] ?? "")) {
      index += 9;
      continue;
    }

    const openEnd = tagEnd(source, index);
    if (openEnd === -1) break;

    let depth = 1;
    let cursor = openEnd + 1;
    let end = -1;

    for (;;) {
      const open = source.indexOf("<template", cursor);
      const close = source.indexOf("</template", cursor);
      if (close === -1) break;

      if (open !== -1 && open < close) {
        const nestedEnd = tagEnd(source, open);
        if (nestedEnd === -1) break;
        depth++;
        cursor = nestedEnd + 1;
      } else {
        const closeEnd = tagEnd(source, close);
        if (closeEnd === -1) break;
        depth--;
        cursor = closeEnd + 1;
        if (depth === 0) {
          end = cursor;
          break;
        }
      }
    }

    if (end === -1) break;
    ranges.push({ start: index, end });
    index = end;
  }

  return ranges;
}

/**
 * @param {string} source
 * @param {number} from Index of a `<`
 * @returns {number} Index of the `>` that closes the tag, or -1
 */
function tagEnd(source, from) {
  let quote = "";
  for (let index = from; index < source.length; index++) {
    const char = source[index];
    if (quote) {
      if (char === quote) quote = "";
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === ">") return index;
  }

  return -1;
}

/**
 * @param {string} source
 * @param {{ start: number, end: number }[]} ranges
 */
function strip(source, ranges) {
  let output = "";
  let cursor = 0;

  for (const range of ranges) {
    output += source.slice(cursor, range.start);
    cursor = range.end;
  }

  return output + source.slice(cursor);
}

/** Keep at most one blank line where removed blocks used to be. @param {string} source */
function collapseBlankLines(source) {
  return `${source
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd()}\n`;
}
