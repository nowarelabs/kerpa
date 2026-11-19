import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { extract, templateRanges } from "../src/extract.js";
import { inject } from "../src/plugin.js";
import { Template } from "../src/template.js";

const DOCUMENT = `<!doctype html>
<html>
  <body>
    <app-root></app-root>

    <template id="app-root">
      <h1 data-slot="title"></h1>
    </template>

    <template id="row">
      <p data-slot="label"></p>
    </template>
  </body>
</html>
`;

test("extracts every template and leaves the page alone", () => {
  const { templates, page } = extract(DOCUMENT);

  assert.deepEqual(
    templates.map((template) => template.id),
    ["app-root", "row"],
  );
  assert.equal(
    templates[0].markup,
    `<template id="app-root">\n  <h1 data-slot="title"></h1>\n</template>`,
  );
  assert.doesNotMatch(page, /<template/);
  assert.match(page, /<app-root><\/app-root>/);
});

test("handles nested templates and quoted angle brackets", () => {
  const source = `<template id="outer"><div title="a > b"><template id="inner"></template></div></template>`;
  const ranges = templateRanges(source);

  assert.deepEqual(ranges, [{ start: 0, end: source.length }]);
});

test("extracts the Mocho corpus", () => {
  const html = readFileSync(new URL("./fixtures/mocho.html", import.meta.url), "utf8");
  const { templates, page } = extract(html);
  const ranges = templateRanges(html);

  assert.equal(templates.length, 134);
  assert.equal(new Set(templates.map((template) => template.id)).size, 134);
  assert.equal(ranges.length, templates.length);
  assert.doesNotMatch(page, /<template/);
  assert.match(page, /<mocho-app><\/mocho-app>/);

  for (const [index, extracted] of templates.entries()) {
    const { template, diagnostics: parsed } = Template.parse(extracted.markup);

    assert.ok(template, `${extracted.id} parses`);
    assert.equal(template.id, extracted.id);
    assert.deepEqual(
      parsed
        .map((item) => item.code)
        .filter((code) => code === 1001 || code === 1002 || code === 1003),
      [],
    );
    assert.match(
      template.moduleSource(),
      new RegExp(`export (interface|type) ${template.dataType}`),
    );
    assert.match(template.moduleSource(), /export type \w+Refs =|export interface \w+Refs \{/);

    // Reformatting is allowed; losing markup is not.
    assert.equal(
      squash(extracted.markup),
      squash(html.slice(ranges[index].start, ranges[index].end)),
    );
  }
});

/** All structure with whitespace removed; tolerant of serializer rewrites. */
function squash(source) {
  return source.replace(/\s+/g, "").replace(/=""/g, "").replace(/&gt;/g, ">").replace(/\/>/g, ">");
}

test("the Mocho page round-trips modulo template placement", () => {
  const html = readFileSync(new URL("./fixtures/mocho.html", import.meta.url), "utf8");
  const { templates, page } = extract(html);

  const rebuilt = inject(page, (indent) =>
    templates.map((template) => template.markup.replace(/^/gm, indent)).join("\n\n"),
  );

  const second = extract(rebuilt);
  assert.deepEqual(
    second.templates.map((template) => template.id),
    templates.map((template) => template.id),
  );
  assert.equal(squash(second.page), squash(page));
});
