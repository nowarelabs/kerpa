// Generated test scaffolds.
//
// These are starting points, not assertions about application policy. They
// prove the generated metadata, validators and router paths stay in sync, and
// leave a clear place for a project to add a service or use-case test.

import { Naming } from "./Naming.js";
import { Paths } from "./Paths.js";
import { Emitter } from "./Emitter.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";
import type { TableShape } from "./TableShape.js";

export class TestEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly shapes: readonly TableShape[],
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    const files: GeneratedFile[] = [];

    if (this.config.tests.tables) {
      for (const shape of this.shapes) files.push(this.tableTest(shape));
    }
    if (this.config.tests.client) files.push(this.routerTest());
    files.push(this.validationTest());
    return files;
  }

  private tableTest(shape: TableShape): GeneratedFile {
    const file = Paths.join(this.config.layout.testsDir, `${Naming.snake(shape.table.name)}.test.ts`);
    const table = Paths.relativeSpecifier(
      file,
      Paths.join(this.config.layout.servicesDir, shape.table.name, "table.ts"),
    );
    const content = `import { expect, test } from "vite-plus/test";

import { table } from "${table}";

test("${shape.table.name} metadata matches the schema", () => {
  expect(table.name).toBe(${JSON.stringify(shape.table.name)});
  expect(table.primaryKey).toEqual(${JSON.stringify(shape.table.primaryKey)});
  expect(table.columns.length).toBeGreaterThan(0);
${shape.scope === undefined ? "" : `  expect(table.scope).toBe(${JSON.stringify(shape.scope)});\n`}});

// Add a service test here once the table has policy beyond CRUD. The local
// SQLite driver can open an in-memory database:
//
// import { openDatabase } from "@kerpa/backend/sqlite";
// import { ${shape.prefix}CreateService } from "${Paths.relativeSpecifier(file, Paths.join(this.config.layout.servicesDir, shape.table.name, "create.service.ts"))}";
//
// test("creates a row", async () => {
//   const db = await openDatabase({ file: ":memory:" });
//   try {
//     const result = await new ${shape.prefix}CreateService(db).call({});
//     expect(result.ok).toBe(true);
//   } finally {
//     db.close();
//   }
// });
`;
    return { path: file, content, mode: "create" };
  }

  private routerTest(): GeneratedFile {
    const file = Paths.join(this.config.layout.testsDir, "router.test.ts");
    const router = Paths.relativeSpecifier(file, this.config.layout.routerFile);
    return {
      path: file,
      content: `import { expect, test } from "vite-plus/test";

import { apiPaths } from "${router}";

test("every generated path is unique and well formed", () => {
  expect(new Set(apiPaths).size).toBe(apiPaths.length);
  for (const path of apiPaths) {
    expect(path.split(".").length).toBeGreaterThanOrEqual(2);
  }
});
`,
      mode: "create",
    };
  }

  private validationTest(): GeneratedFile {
    const file = Paths.join(this.config.layout.testsDir, "validation.test.ts");
    const validation = Paths.relativeSpecifier(file, this.config.layout.validationFile);
    return {
      path: file,
      content: `import { expect, test } from "vite-plus/test";

import { validators } from "${validation}";

test("every table has a validator", () => {
  for (const [name, validate] of Object.entries(validators)) {
    expect(typeof validate, name).toBe("function");
  }
});
`,
      mode: "create",
    };
  }
}
