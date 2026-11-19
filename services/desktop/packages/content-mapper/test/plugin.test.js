import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { formatDiagnostics, TemplatePlugin, inject } from "../src/plugin.js";
import { Template } from "../src/template.js";

test("re-indents markup at the requested depth", () => {
  const { template } = Template.parse(
    `<template id="user-card">
  <article class="card">
    <h3 data-slot="name"></h3>
    <p data-slot="role"></p>
  </article>
</template>
`,
  );

  assert.equal(
    template.format("    "),
    [
      '    <template id="user-card">',
      '      <article class="card">',
      '        <h3 data-slot="name"></h3>',
      '        <p data-slot="role"></p>',
      "      </article>",
      "    </template>",
    ].join("\n"),
  );
});

test("injects before </body> at sibling indentation", () => {
  const html = ["<html>", "  <body>", "    <main></main>", "  </body>", "</html>"].join("\n");
  const output = inject(html, (indent) =>
    [`${indent}<template id="x">`, `${indent}</template>`].join("\n"),
  );

  assert.equal(
    output,
    [
      "<html>",
      "  <body>",
      "    <main></main>",
      "",
      '    <template id="x">',
      "    </template>",
      "",
      "  </body>",
      "</html>",
    ].join("\n"),
  );
});

test("the plugin fails the run on any diagnostic", () => {
  const root = mkdtempSync(join(tmpdir(), "kerpa-plugin-"));
  writeFileSync(join(root, "index.html"), "<!doctype html><html><body></body></html>\n");
  writeFileSync(join(root, "bad.template.html"), `<template id="mismatch"></template>`);

  const plugin = new TemplatePlugin({ root, templatesDir: "." });

  assert.throws(
    () => plugin.check(),
    /bad\.template\.html:1:1 \[1007\] Template id "mismatch" does not match filename "bad\.template\.html"/,
  );
});

test("formats diagnostics with file, position and code", () => {
  assert.equal(
    formatDiagnostics(
      [
        {
          file: "/root/src/a.template.html",
          start: 0,
          length: 1,
          code: 1007,
          line: 3,
          column: 5,
          messageText: "nope",
        },
      ],
      "/root",
    ),
    "src/a.template.html:3:5 [1007] nope",
  );
});
