import assert from "node:assert/strict";
import { test } from "node:test";

import { inject } from "../src/plugin.js";
import { Template } from "../src/template.js";

const USER_CARD = `<template id="user-card">
  <article class="card">
    <h3 data-slot="name"></h3>
    <p data-slot="role"></p>
  </article>
</template>
`;

test("generates a data interface from data-slot nodes", () => {
  const { template, diagnostics } = Template.parse(USER_CARD);

  assert.deepEqual(diagnostics, []);
  assert.equal(template.dataType, "UserCardData");
  assert.match(template.moduleSource(), /export interface UserCardData \{/);
  assert.match(template.moduleSource(), /name: string;/);
  assert.match(template.moduleSource(), /role: string;/);
});

test("narrows slot types", () => {
  const { template } = Template.parse(
    `<template id="cart-line"><span data-slot="qty:number"></span></template>`,
  );

  assert.match(template.moduleSource(), /qty: number;/);
});

test("reports invalid and duplicate slots", () => {
  const { diagnostics } = Template.parse(
    `<template id="bad">
      <span data-slot="not a field"></span>
      <span data-slot="id"></span>
      <span data-slot="id"></span>
      <span data-slot="qty:date"></span>
    </template>`,
  );

  assert.deepEqual(
    diagnostics.map((item) => item.code),
    [1004, 1006, 1005],
  );
});

test("reports structural problems", () => {
  assert.equal(Template.parse("<div></div>").diagnostics[0].code, 1001);
  assert.equal(
    Template.parse(`<template id="a"></template><template id="b"></template>`).diagnostics[0].code,
    1002,
  );
  assert.equal(Template.parse(`<template></template>`).diagnostics[0].code, 1003);
});

test("re-indents markup at the requested depth", () => {
  const { template } = Template.parse(USER_CARD);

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
