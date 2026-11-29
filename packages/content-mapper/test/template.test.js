import assert from "node:assert/strict";
import { test } from "node:test";

import { Template } from "../src/template.js";

const USER_CARD = `<template id="user-card">
  <article class="card">
    <h3 data-slot="name"></h3>
    <p data-slot="qty:number"></p>
    <span data-slot="active:boolean"></span>
    <button data-ref="inc">+1</button>
  </article>
</template>
`;

/** @param {string} content */
function codes(content) {
  return Template.parse(content).diagnostics.map((item) => item.code);
}

test("generates a data interface from data-slot nodes", () => {
  const { template, diagnostics } = Template.parse(USER_CARD);

  assert.deepEqual(diagnostics, []);
  assert.equal(template.dataType, "UserCardData");
  const source = template.moduleSource();
  assert.match(source, /export interface UserCardData \{/);
  assert.match(source, /name: string;/);
  assert.match(source, /qty: number;/);
  assert.match(source, /active: boolean;/);
});

test("generates a typed refs interface from data-ref nodes", () => {
  const { template, diagnostics } = Template.parse(`
    <template id="kerpa-counter">
      <span data-ref="label"></span>
      <button data-ref="inc"></button>
      <input data-ref="control" />
      <select data-ref="status"></select>
      <demo-cart data-ref="cart"></demo-cart>
      <svg data-ref="icon"></svg>
    </template>`);

  assert.deepEqual(diagnostics, []);
  assert.equal(template.refsType, "KerpaCounterRefs");
  assert.deepEqual(template.refs, [
    { name: "label", tag: "span", type: "HTMLSpanElement" },
    { name: "inc", tag: "button", type: "HTMLButtonElement" },
    { name: "control", tag: "input", type: "HTMLInputElement" },
    { name: "status", tag: "select", type: "HTMLSelectElement" },
    { name: "cart", tag: "demo-cart", type: "HTMLElement" },
    { name: "icon", tag: "svg", type: "Element" },
  ]);

  const source = template.moduleSource();
  assert.match(source, /export interface KerpaCounterRefs \{/);
  assert.match(source, /inc: HTMLButtonElement;/);
  assert.match(source, /cart: HTMLElement;/);
  assert.match(source, /icon: Element;/);
});

test("always emits both contracts", () => {
  const { template } = Template.parse(`<template id="empty"></template>`);
  const source = template.moduleSource();

  assert.match(source, /export type EmptyData = Record<never, never>;/);
  assert.match(source, /export type EmptyRefs = Record<never, never>;/);
});

test("generates typed keyed lists", () => {
  const { template, diagnostics } = Template.parse(`
    <template id="demo-stat-list">
      <dl data-each="items" data-item="demo-stat" data-key="id"></dl>
      <p data-slot="title"></p>
    </template>`);

  assert.deepEqual(diagnostics, []);
  assert.deepEqual(template.lists, [{ name: "items", item: "demo-stat", key: "id" }]);
  assert.deepEqual(
    template.fields.map((field) => field.name),
    ["items", "title"],
  );

  const source = template.moduleSource();
  assert.match(source, /import type \{ DemoStatData \} from "\.\/demo-stat\.template\.html";/);
  assert.match(source, /items: DemoStatData\[\];/);
  assert.match(source, /title: string;/);
});

test("accepts a discovered import resolver", () => {
  const { template } = Template.parse(`
    <template id="page">
      <ul data-each="rows" data-item="row" data-key="id"></ul>
    </template>`);

  const source = template.moduleSource({
    importSpecifier: (id) => `../../rows/${id}.template.html`,
  });

  assert.match(source, /from "\.\.\/\.\.\/rows\/row\.template\.html";/);
  assert.match(source, /rows: RowData\[\];/);
});

test("reports duplicate, invalid and typed slots", () => {
  assert.deepEqual(
    codes(`<template id="bad">
      <span data-slot="not a field"></span>
      <span data-slot="id"></span>
      <span data-slot="id"></span>
      <span data-slot="qty:date"></span>
      <span data-slot="ratio:number:extra"></span>
    </template>`),
    [1010, 1004, 1005, 1010],
  );
});

test("reports duplicate refs", () => {
  assert.deepEqual(
    codes(`<template id="dup">
      <span data-ref="label"></span>
      <span data-ref="label"></span>
    </template>`),
    [1012],
  );
});

test("reports list contract problems", () => {
  assert.deepEqual(
    codes(`<template id="list">
      <dl data-each="items" data-item="row"></dl>
      <dl data-each="other"></dl>
    </template>`),
    [1011, 1014],
  );
});

test("validates data-bind against declared fields", () => {
  const valid = Template.parse(`
    <template id="card">
      <span data-slot="name"></span>
      <span data-slot="qty:number"></span>
      <span data-slot="soldOut:boolean"></span>
      <button data-bind="name, qty:show, soldOut:class:opacity-50"></button>
    </template>`);
  assert.deepEqual(valid.diagnostics, []);
  assert.deepEqual(valid.template.bindings, [
    { name: "name" },
    { name: "qty", operation: "show" },
    { name: "soldOut", operation: "class", target: "opacity-50" },
  ]);

  assert.deepEqual(
    codes(
      `<template id="card"><span data-slot="name"></span><b data-bind="missing"></b></template>`,
    ),
    [1013],
  );

  assert.deepEqual(
    codes(
      `<template id="card"><span data-slot="name"></span><b data-bind="name:sparkle"></b></template>`,
    ),
    [1013],
  );

  assert.deepEqual(
    codes(
      `<template id="card"><span data-slot="name"></span><b data-bind="name:attr"></b></template>`,
    ),
    [1013],
  );
});

test("exports keyed list metadata to the runtime", () => {
  const { template } = Template.parse(`
    <template id="list">
      <dl data-each="items" data-item="row" data-key="id"></dl>
    </template>`);

  const source = template.browserSource();
  assert.match(source, /export const lists = \[\{"name":"items","item":"row","key":"id"\}\];/);
  assert.match(source, /export function createTemplate\(tag\)/);
  assert.match(template.createTemplateSource(), /export function createTemplate\(tag\)/);
  assert.match(
    template.moduleSource(),
    /export declare function createTemplate\(tag: string\): HTMLElement;/,
  );
});

test("checks the filename against the template id", () => {
  const content = `<template id="user-card"><span data-slot="name"></span></template>`;

  assert.deepEqual(
    Template.parse(content, { fileName: "user-card.template.html" }).diagnostics,
    [],
  );
  assert.deepEqual(
    Template.parse(content, { fileName: "card.template.html" }).diagnostics.map(
      (item) => item.code,
    ),
    [1007],
  );
});

test("reports structural problems", () => {
  assert.deepEqual(codes("<div></div>"), [1001]);
  assert.deepEqual(codes(`<template id="a"></template><template id="b"></template>`), [1002]);
  assert.deepEqual(codes(`<template></template>`), [1003]);
});

test("positions point at the failing directive", () => {
  const { diagnostics } = Template.parse(`<template id="x">
  <span data-slot="ok"></span>
  <span data-slot="not a field"></span>
</template>`);

  assert.equal(diagnostics[0].line, 3);
  assert.ok(diagnostics[0].column > 1);
});
