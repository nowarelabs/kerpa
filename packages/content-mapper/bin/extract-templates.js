#!/usr/bin/env node

// Extract every `<template>` block from one HTML document into its own file.
//
// Usage: extract-templates <input.html> <outDir> [--page <file>]
//   input    document that still contains its `<template>` elements
//   outDir   directory that receives `<id>.template.html` files
//   --page   page file without templates, default: <outDir>/index.html

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { extract } from "../src/extract.js";
import { TEMPLATE_EXTENSION } from "../src/template.js";

const args = process.argv.slice(2);
const pageFlag = args.indexOf("--page");
const pageFile = pageFlag === -1 ? undefined : args[pageFlag + 1];
const positional = args.filter(
  (_arg, index) => pageFlag === -1 || (index !== pageFlag && index !== pageFlag + 1),
);

const [input, outDir = "."] = positional;
if (!input) {
  process.stderr.write("usage: extract-templates <input.html> <outDir> [--page <file>]\n");
  process.exit(1);
}

const output = resolve(outDir);
const extraction = extract(readFileSync(resolve(input), "utf8"));
mkdirSync(output, { recursive: true });

for (const template of extraction.templates) {
  writeFileSync(join(output, `${template.id}${TEMPLATE_EXTENSION}`), `${template.markup}\n`);
}

writeFileSync(pageFile ? resolve(pageFile) : join(output, "index.html"), extraction.page);

process.stdout.write(`extracted ${extraction.templates.length} templates into ${output}\n`);

if (extraction.diagnostics.length > 0) {
  process.stderr.write(`${extraction.diagnostics.join("\n")}\n`);
}
