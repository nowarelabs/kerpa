#!/usr/bin/env node

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { Queries } from "../src/queries.js";
import { ambientSource } from "../src/typing.js";

const root = resolve(process.argv[2] ?? process.cwd());
const output = resolve(root, process.argv[3] ?? "src/types/sql.d.ts");
const queries = await Queries.discover({ root });
const diagnostics = queries.check();

if (diagnostics.length > 0) {
  process.stderr.write(
    `${diagnostics
      .map(
        (item) =>
          `${item.file}:${item.line ?? 1}:${item.column ?? 1} [${item.code}] ${item.messageText}`,
      )
      .join("\n")}\n`,
  );
}

if (diagnostics.some((item) => item.severity !== "warning")) process.exit(1);

mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, ambientSource(queries.queries(), root));
queries.close();
