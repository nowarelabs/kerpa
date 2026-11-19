import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { Pages } from "../src/pages.js";

/**
 * Build a throwaway project and return its root.
 *
 * @param {Record<string, string>} files path relative to root -> content
 */
function project(files) {
  const root = mkdtempSync(join(tmpdir(), "kerpa-pages-"));
  writeFileSync(join(root, "index.html"), "<!doctype html><html><body></body></html>\n");

  for (const [path, content] of Object.entries(files)) {
    const file = join(root, "src", path);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, content);
  }

  return root;
}

/** @param {import("../src/pages.js").Pages} pages */
function codes(pages) {
  return pages.check().map((item) => item.code);
}

test("groups templates by the nearest index.html", () => {
  const root = project({
    "app/lib/templates/user-card.template.html": `<template id="user-card"></template>`,
    "app/lib/templates/pages/sell.template.html": `<template id="sell"></template>`,
  });
  const pages = Pages.discover({ root });

  assert.equal(pages.size, 1);
  assert.deepEqual(
    pages
      .templates()
      .map((template) => template.id)
      .sort((a, b) => a.localeCompare(b)),
    ["sell", "user-card"],
  );
  assert.equal(pages.pagePaths()[0], join(root, "index.html"));
});

test("resolves relative import specifiers across groups", () => {
  const root = project({
    "templates/pages/sell.template.html": `<template id="sell">
      <ul data-each="rows" data-item="cart-line" data-key="id"></ul>
    </template>`,
    "templates/rows/cart-line.template.html": `<template id="cart-line"></template>`,
  });
  const pages = Pages.discover({ root });
  const sell = pages.templates().find((template) => template.id === "sell");
  assert.ok(sell);

  const specifier = pages.specifierFor(join(root, "src/templates/pages/sell.template.html"))(
    "cart-line",
  );
  assert.equal(specifier, "../rows/cart-line.template.html");
  assert.match(sell.moduleSource({ importSpecifier: () => specifier }), /\.\.\/rows\/cart-line/);
});

test("reports duplicate template ids as 1006", () => {
  const root = project({
    "a/card.template.html": `<template id="card"><span data-slot="a"></span></template>`,
    "b/card.template.html": `<template id="card"><span data-slot="b"></span></template>`,
  });
  const pages = Pages.discover({ root });

  assert.deepEqual(codes(pages), [1006]);
  assert.match(pages.byId.get("card") ?? "", /a[/\\]card\.template\.html$/);
});

test("reports filename mismatches as 1007", () => {
  const root = project({
    "a.template.html": `<template id="card"></template>`,
  });

  assert.deepEqual(codes(Pages.discover({ root })), [1007]);
});

test("reports unresolved items as 1014", () => {
  const root = project({
    "list.template.html": `<template id="list">
      <dl data-each="items" data-item="missing" data-key="id"></dl>
    </template>`,
  });

  assert.deepEqual(codes(Pages.discover({ root })), [1014]);
});

test("reports keys missing from child data as 1011", () => {
  const root = project({
    "list.template.html": `<template id="list">
      <dl data-each="items" data-item="row" data-key="nope"></dl>
    </template>`,
    "row.template.html": `<template id="row"><span data-slot="id"></span></template>`,
  });

  assert.deepEqual(codes(Pages.discover({ root })), [1011]);
});

test("accepts a key declared by the child", () => {
  const root = project({
    "list.template.html": `<template id="list">
      <dl data-each="items" data-item="row" data-key="id"></dl>
    </template>`,
    "row.template.html": `<template id="row"><span data-slot="id"></span></template>`,
  });

  assert.deepEqual(codes(Pages.discover({ root })), []);
});

test("reports circular list imports as 1008", () => {
  const root = project({
    "a.template.html": `<template id="a">
      <ul data-each="items" data-item="b" data-key="id"></ul>
      <span data-slot="id"></span>
    </template>`,
    "b.template.html": `<template id="b">
      <ul data-each="items" data-item="a" data-key="id"></ul>
      <span data-slot="id"></span>
    </template>`,
  });

  const diagnostics = Pages.discover({ root }).check();
  assert.deepEqual(
    diagnostics.map((item) => item.code),
    [1008, 1008],
  );
});

test("does not report a cycle for a shared child", () => {
  const root = project({
    "page.template.html": `<template id="page">
      <ul data-each="left" data-item="row" data-key="id"></ul>
      <ul data-each="right" data-item="row" data-key="id"></ul>
    </template>`,
    "row.template.html": `<template id="row"><span data-slot="id"></span></template>`,
  });

  assert.deepEqual(codes(Pages.discover({ root })), []);
});

test("keeps per-file diagnostics with their file", () => {
  const root = project({
    "bad.template.html": `<template id="bad"><span data-slot="no field"></span></template>`,
  });

  const [diagnostic] = Pages.discover({ root }).check();
  assert.equal(diagnostic.code, 1010);
  assert.equal(diagnostic.file, join(root, "src", "bad.template.html"));
  assert.equal(diagnostic.line, 1);
});
