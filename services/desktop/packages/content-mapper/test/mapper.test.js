import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";

import { TemplateMapper } from "../src/mapper.js";

test("transforms a template into a typed module", () => {
  const mapper = new TemplateMapper();
  const result = mapper.onTransform({
    fileName: "/project/src/templates/counter.template.html",
    content: `<template id="counter">
      <span data-slot="label"></span>
      <button data-ref="inc"></button>
    </template>`,
  });

  assert.equal(result.extension, ".ts");
  assert.deepEqual(result.diagnostics, []);
  assert.match(result.text, /export interface CounterData \{/);
  assert.match(result.text, /label: string;/);
  assert.match(result.text, /export interface CounterRefs \{/);
  assert.match(result.text, /inc: HTMLButtonElement;/);
});

test("resolves list imports from the template file", () => {
  const root = mkdtempSync(join(tmpdir(), "kerpa-mapper-"));
  const directory = join(root, "templates");
  writeFileSync(
    join(root, "templates-rows.template.html"),
    `<template id="templates-rows"></template>`,
  );

  const mapper = new TemplateMapper();
  const result = mapper.onTransform({
    fileName: join(directory, "list.template.html"),
    content: `<template id="list">
      <dl data-each="items" data-item="templates-rows" data-key="id"></dl>
    </template>`,
  });

  assert.match(result.text, /from "\.\.\/templates-rows\.template\.html";/);
  assert.match(result.text, /items: TemplatesRowsData\[\];/);
});

test("reports the filename mismatch through the mapper", () => {
  const mapper = new TemplateMapper();
  const result = mapper.onTransform({
    fileName: "/project/src/templates/counter.template.html",
    content: `<template id="other"></template>`,
  });

  assert.deepEqual(
    result.diagnostics.map((item) => item.code),
    [1007],
  );
});

test("rejects transform requests without a filename", () => {
  const mapper = new TemplateMapper();
  assert.throws(() => mapper.onTransform({ content: "<template></template>" }), /fileName/);
});

test("speaks LSP framing over the provided streams", async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const messages = [];

  output.on("data", (chunk) => messages.push(chunk));
  new TemplateMapper().run({ stdin: input, stdout: output });

  const body = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: 1 },
  });
  input.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);

  await new Promise((resolve) => setImmediate(resolve));

  const response = Buffer.concat(messages).toString("utf8");
  assert.match(response, /Content-Length: \d+\r\n\r\n/);
  const payload = JSON.parse(response.slice(response.indexOf("\r\n\r\n") + 4));
  assert.equal(payload.id, 1);
  assert.equal(payload.result.protocolVersion, 1);
  assert.equal(payload.result.positionEncoding, "utf-16");
  assert.equal(payload.result.diagnosticSource, "kerpa-template");

  input.end();
});
