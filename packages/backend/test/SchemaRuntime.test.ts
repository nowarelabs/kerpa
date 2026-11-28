import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { DdlReader, SchemaFingerprint } from "@kerpa/schema";

import { openDatabase } from "../src/LocalDatabase.js";
import { Planner } from "../src/Planner.js";
import type { TableMeta } from "../src/table.js";
import type { Result } from "../src/types.js";

const directories: string[] = [];

const DDL = `
CREATE TABLE parents (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE
);
CREATE TABLE children (
  id INTEGER PRIMARY KEY,
  parent_id INTEGER NOT NULL REFERENCES parents(id) ON DELETE CASCADE,
  name TEXT DEFAULT 'guest',
  score INTEGER DEFAULT (1 + 2),
  doubled INTEGER GENERATED ALWAYS AS (score * 2) STORED,
  UNIQUE (parent_id, name)
);
CREATE UNIQUE INDEX children_active_name ON children(name) WHERE score > 0;
CREATE VIEW child_summary AS SELECT id, name, score, doubled FROM children;
`;

const children: TableMeta = {
  name: "children",
  primaryKey: ["id"],
  columns: ["id", "parent_id", "name", "score", "doubled"],
  nullable: [],
  databaseDefaults: ["id", "name", "score"],
  generated: ["doubled"],
  writable: ["id", "parent_id", "name", "score"],
  defaults: {},
};

interface ChildRow {
  id: number;
  parent_id: number;
  name: string;
  score: number;
  doubled: number;
}

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`${result.problem.code}: ${result.problem.detail}`);
  return result.value;
}

async function temporaryRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "kerpa-schema-runtime-"));
  directories.push(root);
  return root;
}

describe("schema.json runtime mutations", () => {
  it("enforces replayed defaults, generated values, constraints, indexes, and cascades", async () => {
    const root = await temporaryRoot();
    const schema = await new DdlReader(DDL).read();
    const schemaFile = join(root, "src/db/schema.json");
    await mkdir(dirname(schemaFile), { recursive: true });
    await writeFile(schemaFile, SchemaFingerprint.toJson(schema), "utf8");

    const db = await openDatabase({ root, file: "db.sqlite3" });
    const planner = new Planner();

    try {
      unwrap(await db.run("INSERT INTO parents (id, code) VALUES (1, 'p1'), (2, 'p2')"));
      const created = planner.insertPlan(children, { parent_id: 1 });
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      expect(unwrap(await db.get<ChildRow>(created.value.sql, created.value.args))).toEqual({
        id: 1,
        parent_id: 1,
        name: "guest",
        score: 3,
        doubled: 6,
      });
      expect(unwrap(await db.get<ChildRow>("SELECT * FROM child_summary WHERE id = 1"))).toEqual({
        id: 1,
        name: "guest",
        score: 3,
        doubled: 6,
      });

      const update = planner.updatePlan(children, 1, { name: "changed", score: 5 });
      expect(update.ok).toBe(true);
      if (!update.ok) return;
      expect(unwrap(await db.get<ChildRow>(update.value.sql, update.value.args))).toEqual({
        id: 1,
        parent_id: 1,
        name: "changed",
        score: 5,
        doubled: 10,
      });

      const duplicate = planner.insertPlan(children, { parent_id: 2, name: "changed" });
      expect(duplicate.ok).toBe(true);
      if (!duplicate.ok) return;
      const duplicateResult = await db.get(duplicate.value.sql, duplicate.value.args);
      expect(duplicateResult.ok).toBe(false);
      if (!duplicateResult.ok) {
        expect(duplicateResult.problem.code).toBe("DUPLICATE_FIELD_ERROR");
      }

      const inactive = planner.insertPlan(children, {
        parent_id: 2,
        name: "changed",
        score: 0,
      });
      expect(inactive.ok).toBe(true);
      if (!inactive.ok) return;
      expect(unwrap(await db.get<ChildRow>(inactive.value.sql, inactive.value.args))!.doubled).toBe(
        0,
      );

      const missingParent = planner.insertPlan(children, { parent_id: 99 });
      expect(missingParent.ok).toBe(true);
      if (!missingParent.ok) return;
      const foreignKeyResult = await db.get(missingParent.value.sql, missingParent.value.args);
      expect(foreignKeyResult.ok).toBe(false);
      if (!foreignKeyResult.ok) {
        expect(foreignKeyResult.problem.code).toBe("VALIDATION_ERROR");
      }

      expect(planner.updatePlan(children, 1, { doubled: 20 }).ok).toBe(false);
      expect(unwrap(await db.run("DELETE FROM parents WHERE id = 1")).changes).toBe(1);
      expect(unwrap(await db.all<{ id: number }>("SELECT id FROM children ORDER BY id"))).toEqual([
        { id: 2 },
      ]);
    } finally {
      db.close();
    }
  });
});
