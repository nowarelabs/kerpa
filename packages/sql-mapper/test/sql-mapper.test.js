import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";

import { DdlReader, SchemaFingerprint } from "@kerpa/schema";

import { SqlMapper } from "../src/mapper.js";
import { formatDiagnostics, sqlQueries } from "../src/plugin.js";
import { SqlFile } from "../src/query.js";
import { Queries } from "../src/queries.js";
import { SchemaContext } from "../src/schema.js";
import { ambientSource, moduleSource, runtimeSource } from "../src/typing.js";

const USERS = `CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  age INTEGER,
  score REAL,
  data BLOB
);`;

const USERS_AND_TEAMS = `CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  age INTEGER,
  score REAL,
  data BLOB,
  team_id INTEGER
);
CREATE TABLE teams (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);`;

const USERS_UNIQUE = `CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  age INTEGER,
  score REAL,
  data BLOB
);`;

function project(files) {
  const root = mkdtempSync(join(tmpdir(), "kerpa-sql-mapper-"));
  for (const [path, content] of Object.entries(files)) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  return root;
}

function withSchema(root, run) {
  return SchemaContext.load({ root }).then(async (schema) => {
    try {
      return await run(schema);
    } finally {
      schema.close();
    }
  });
}

test("infers direct columns, expressions and repeated named parameters", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse(
      `-- @kerpa cardinality=maybeOne
       SELECT id, name AS display_name, age + 1 AS next_age,
              coalesce(name, 'x') AS fallback
       FROM users
       WHERE id = :id AND name = @name AND id = $id;`,
      { fileName: join(root, "src/db/queries/get-user.sql"), schema },
    );

    assert.deepEqual(query.diagnostics, []);
    assert.deepEqual(query.paramNames, ["id", "name"]);
    assert.equal(query.paramTypes.get("id"), "number");
    assert.equal(query.paramTypes.get("name"), "string");
    assert.deepEqual(
      query.columns.map(({ name, type }) => [name, type]),
      [
        ["id", "number"],
        ["display_name", "string"],
        ["next_age", "number | null"],
        ["fallback", "string"],
      ],
    );
    assert.equal(query.cardinality, "maybeOne");
    assert.match(query.preparedSql, /id = \? AND name = \? AND id = \?/);
  });
});

test("uses STRICT ANY and contextual primary-key nullability", async () => {
  const root = project({
    "src/db/migrations/0001_keys.sql": `
      CREATE TABLE ordinary (id TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE strict_items (id TEXT PRIMARY KEY, payload ANY) STRICT;
      CREATE TABLE without_rowid (id INTEGER PRIMARY KEY, value TEXT) WITHOUT ROWID;
    `,
  });
  await withSchema(root, async (schema) => {
    assert.equal(schema.column("ordinary", "id").nullable, true);
    assert.equal(schema.column("strict_items", "id").nullable, false);
    assert.equal(schema.column("strict_items", "payload").affinity, "any");
    assert.equal(schema.column("without_rowid", "id").nullable, false);

    const ordinary = await SqlFile.parse("SELECT id, value FROM ordinary WHERE id = :id;", {
      fileName: join(root, "src/db/queries/ordinary.sql"),
      schema,
    });
    assert.deepEqual(ordinary.diagnostics, []);
    assert.equal(ordinary.paramTypes.get("id"), "string | null");

    const strict = await SqlFile.parse(
      "SELECT id, payload FROM strict_items WHERE id = :id AND payload = :payload;",
      { fileName: join(root, "src/db/queries/strict.sql"), schema },
    );
    assert.deepEqual(strict.diagnostics, []);
    assert.equal(strict.paramTypes.get("id"), "string");
    assert.equal(strict.paramTypes.get("payload"), "unknown | null");

    const withoutRowid = await SqlFile.parse(
      "SELECT id, value FROM without_rowid WHERE id = :id;",
      { fileName: join(root, "src/db/queries/without-rowid.sql"), schema },
    );
    assert.deepEqual(withoutRowid.diagnostics, []);
    assert.equal(withoutRowid.paramTypes.get("id"), "number");
  });
});

test("ignores placeholder-looking text in strings, comments and quoted identifiers", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse(
      `SELECT id FROM users
       WHERE id = :id AND name = ':fake' AND name = @real
         AND name <> ":quoted" /* :comment */;`,
      { fileName: join(root, "src/db/queries/find.sql"), schema },
    );
    assert.deepEqual(query.paramNames, ["id", "real"]);
    assert.equal(query.paramTypes.get("real"), "string");
  });
});

test("does not treat quoted semicolons or question marks as SQL syntax", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse(
      "SELECT ';' AS semi, '?' AS question FROM users WHERE name = :café AND age = :na$me;",
      { fileName: join(root, "src/db/queries/quoted.sql"), schema },
    );

    assert.deepEqual(
      query.diagnostics.filter((item) => item.code === 2002),
      [],
    );
    assert.deepEqual(query.paramNames, ["café", "na$me"]);
    assert.equal(query.paramTypes.get("café"), "string");
    assert.equal(query.paramTypes.get("na$me"), "number | null");
    assert.equal(
      query.preparedSql,
      "SELECT ';' AS semi, '?' AS question FROM users WHERE name = ? AND age = ?;",
    );
  });
});

test("unions output types across every set-operation branch", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse(
      `SELECT id AS value FROM users
       UNION ALL SELECT name AS value FROM users
       UNION SELECT age AS value FROM users;`,
      { fileName: join(root, "src/db/queries/union.sql"), schema },
    );

    assert.deepEqual(query.diagnostics, []);
    assert.deepEqual(
      query.columns.map(({ name, type }) => [name, type]),
      [["value", "number | string | null"]],
    );
  });
});

test("warns instead of assigning a resolved type to an unresolved parameter origin", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse(
      "WITH ids AS (SELECT rowid AS rid FROM users) SELECT rid FROM ids WHERE rid = :id;",
      { fileName: join(root, "src/db/queries/rowid.sql"), schema },
    );

    assert.equal(query.columns[0].type, "number");
    assert.equal(
      query.paramTypes.get("id"),
      "null | string | number | ArrayBuffer | boolean | bigint | Uint8Array | Date",
    );
    assert.equal(query.diagnostics.length, 1);
    assert.equal(query.diagnostics[0].severity, "warning");
    assert.match(query.diagnostics[0].messageText, /parameter "id"; using SqlValue/);
  });
});

test("maps INSERT parameters by column and infers RETURNING columns", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse(
      "INSERT INTO users(name, age) VALUES (:name, :age) RETURNING id, name, age;",
      { fileName: join(root, "src/db/queries/create-user.sql"), schema },
    );
    assert.deepEqual(query.diagnostics, []);
    assert.equal(query.paramTypes.get("name"), "string");
    assert.equal(query.paramTypes.get("age"), "number | null");
    assert.deepEqual(
      query.columns.map((column) => column.type),
      ["number", "string", "number | null"],
    );
    assert.equal(query.cardinality, "many");
  });
});

test("uses ASTs for CTE columns, CASE expressions and nested parameters", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse(
      `WITH adults AS (
         SELECT id, name, age FROM users WHERE age >= :min
       )
       SELECT a.id, a.name,
              CASE WHEN a.age BETWEEN :low AND :high THEN a.name ELSE 'unknown' END AS label
       FROM adults a
       WHERE a.id IN (:first, :second);`,
      { fileName: join(root, "src/db/queries/adults.sql"), schema },
    );

    assert.deepEqual(query.diagnostics, []);
    assert.deepEqual(Object.fromEntries(query.paramTypes), {
      min: "number | null",
      low: "number | null",
      high: "number | null",
      first: "number",
      second: "number",
    });
    assert.deepEqual(
      query.columns.map(({ name, type }) => [name, type]),
      [
        ["id", "number"],
        ["name", "string"],
        ["label", "string"],
      ],
    );
  });
});

test("uses ASTs for UPDATE assignments", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse(
      "UPDATE users SET name = :name, age = :age WHERE id = :id RETURNING id, name;",
      { fileName: join(root, "src/db/queries/update-user.sql"), schema },
    );

    assert.deepEqual(query.diagnostics, []);
    assert.deepEqual(Object.fromEntries(query.paramTypes), {
      name: "string",
      age: "number | null",
      id: "number",
    });
    assert.deepEqual(
      query.columns.map(({ name, type }) => [name, type]),
      [
        ["id", "number"],
        ["name", "string"],
      ],
    );
  });
});

test("maps every row of a multi-row INSERT from the AST", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse(
      "INSERT INTO users (name, age) VALUES (:name, :age), (:other_name, :other_age) RETURNING id;",
      { fileName: join(root, "src/db/queries/create-users.sql"), schema },
    );

    assert.deepEqual(query.diagnostics, []);
    assert.deepEqual(Object.fromEntries(query.paramTypes), {
      name: "string",
      age: "number | null",
      other_name: "string",
      other_age: "number | null",
    });
  });
});

test("infers scalar subqueries and scopes outer-join nullability", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS_AND_TEAMS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse(
      `SELECT u.id, u.name, t.id AS team_id, t.name AS team_name,
              (SELECT COUNT(*) FROM teams WHERE teams.id = u.team_id) AS team_count
       FROM users u LEFT JOIN teams t ON t.id = u.team_id;`,
      { fileName: join(root, "src/db/queries/team-summary.sql"), schema },
    );

    assert.deepEqual(query.diagnostics, []);
    assert.deepEqual(
      query.columns.map(({ name, type }) => [name, type]),
      [
        ["id", "number"],
        ["name", "string"],
        ["team_id", "number | null"],
        ["team_name", "string | null"],
        ["team_count", "number | null"],
      ],
    );
  });
});

test("falls back to token inference for valid SQLite syntax unsupported by the parser", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse(
      "SELECT [users].[id] FROM [users] WHERE [users].[id] = :id;",
      { fileName: join(root, "src/db/queries/bracketed.sql"), schema },
    );

    assert.deepEqual(query.diagnostics, []);
    assert.equal(query.paramTypes.get("id"), "number");
    assert.equal(query.columns[0].type, "number");
  });
});

test("keeps SQLite prepare as the final validator when AST parsing succeeds", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse("SELECT id FROM missing_table WHERE id = :id;", {
      fileName: join(root, "src/db/queries/missing.sql"),
      schema,
    });

    assert.ok(
      query.diagnostics.some(
        (item) => item.code === 2001 && item.messageText.includes("missing_table"),
      ),
    );
  });
});

test("infers chained and recursive CTEs", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const chained = await SqlFile.parse(
      `WITH base AS (
         SELECT id, name, age FROM users WHERE age >= :min
       ), adults AS (
         SELECT id, name FROM base WHERE id <> :excluded
       )
       SELECT id, name FROM adults WHERE name LIKE :pattern;`,
      { fileName: join(root, "src/db/queries/chained.sql"), schema },
    );
    assert.deepEqual(chained.diagnostics, []);
    assert.deepEqual(Object.fromEntries(chained.paramTypes), {
      min: "number | null",
      excluded: "number",
      pattern: "string",
    });
    assert.deepEqual(
      chained.columns.map(({ name, type }) => [name, type]),
      [
        ["id", "number"],
        ["name", "string"],
      ],
    );

    const recursive = await SqlFile.parse(
      `WITH RECURSIVE numbers(n) AS (
         SELECT 1
         UNION ALL
         SELECT n + 1 FROM numbers WHERE n < :max
       )
       SELECT n FROM numbers WHERE n > :min;`,
      { fileName: join(root, "src/db/queries/numbers.sql"), schema },
    );
    assert.deepEqual(recursive.diagnostics, []);
    assert.deepEqual(Object.fromEntries(recursive.paramTypes), {
      max: "number | null",
      min: "number | null",
    });
    assert.deepEqual(
      recursive.columns.map(({ name, type }) => [name, type]),
      [["n", "number | null"]],
    );
  });
});

test("falls back for CTE UPDATE and DELETE without losing parameter types", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const update = await SqlFile.parse(
      `WITH changed AS (
         SELECT id FROM users WHERE age >= :min
       )
       UPDATE users SET name = :name
       WHERE id IN (SELECT id FROM changed)
       RETURNING id, name;`,
      { fileName: join(root, "src/db/queries/update-changed.sql"), schema },
    );
    assert.deepEqual(update.diagnostics, []);
    assert.deepEqual(Object.fromEntries(update.paramTypes), {
      min: "number | null",
      name: "string",
    });
    assert.deepEqual(
      update.columns.map(({ name, type }) => [name, type]),
      [
        ["id", "number"],
        ["name", "string"],
      ],
    );

    const remove = await SqlFile.parse(
      `WITH old AS (
         SELECT id FROM users WHERE age < :max
       )
       DELETE FROM users
       WHERE id IN (SELECT id FROM old)
       RETURNING id;`,
      { fileName: join(root, "src/db/queries/delete-old.sql"), schema },
    );
    assert.deepEqual(remove.diagnostics, []);
    assert.equal(remove.paramTypes.get("max"), "number | null");
    assert.deepEqual(
      remove.columns.map(({ name, type }) => [name, type]),
      [["id", "number"]],
    );
  });
});

test("infers simple CASE parameters and nested CASE results", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse(
      `SELECT CASE age
         WHEN :threshold THEN
           CASE WHEN name = :name THEN upper(name) ELSE 'other' END
         ELSE 'unknown'
       END AS label
       FROM users;`,
      { fileName: join(root, "src/db/queries/case-label.sql"), schema },
    );

    assert.deepEqual(query.diagnostics, []);
    assert.deepEqual(Object.fromEntries(query.paramTypes), {
      threshold: "number | null",
      name: "string",
    });
    assert.deepEqual(
      query.columns.map(({ name, type }) => [name, type]),
      [["label", "string | null"]],
    );
  });
});

test("maps INSERT SELECT parameters through token fallback", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse(
      "INSERT INTO users (name, age) SELECT :name, :age RETURNING id;",
      { fileName: join(root, "src/db/queries/insert-select.sql"), schema },
    );

    assert.deepEqual(query.diagnostics, []);
    assert.deepEqual(Object.fromEntries(query.paramTypes), {
      name: "string",
      age: "number | null",
    });
    assert.deepEqual(
      query.columns.map(({ name, type }) => [name, type]),
      [["id", "number"]],
    );
  });
});

test("preserves UPSERT and RETURNING through token fallback", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS_UNIQUE });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse(
      `INSERT INTO users (name, age) VALUES (:name, :age)
       ON CONFLICT(name) DO UPDATE SET age = excluded.age
       RETURNING id, name;`,
      { fileName: join(root, "src/db/queries/upsert-user.sql"), schema },
    );

    assert.deepEqual(query.diagnostics, []);
    assert.deepEqual(Object.fromEntries(query.paramTypes), {
      name: "string",
      age: "number | null",
    });
    assert.deepEqual(
      query.columns.map(({ name, type }) => [name, type]),
      [
        ["id", "number"],
        ["name", "string"],
      ],
    );
  });
});

test("infers window functions and keeps JSON scalar extraction conservative", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS_AND_TEAMS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse(
      `SELECT id,
              row_number() OVER (PARTITION BY team_id ORDER BY name) AS position,
              sum(age) OVER (PARTITION BY team_id) AS total,
              data -> :path AS raw,
              data ->> :path AS extracted
       FROM users;`,
      { fileName: join(root, "src/db/queries/window-json.sql"), schema },
    );

    assert.deepEqual(
      query.columns.map(({ name, type }) => [name, type]),
      [
        ["id", "number"],
        ["position", "number"],
        ["total", "number | null"],
        ["raw", "string | null"],
        ["extracted", "null | string | number | ArrayBuffer"],
      ],
    );
    assert.deepEqual(Object.fromEntries(query.paramTypes), { path: "string" });
    assert.equal(query.diagnostics.length, 1);
    assert.equal(query.diagnostics[0].code, 2901);
    assert.match(query.diagnostics[0].messageText, /extracted/);
  });
});

test("handles quoted identifiers through AST inference", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse(
      'SELECT "u"."id", `u`.`name` FROM "users" AS "u" WHERE "u"."id" = :id;',
      { fileName: join(root, "src/db/queries/quoted.sql"), schema },
    );

    assert.deepEqual(query.diagnostics, []);
    assert.equal(query.paramTypes.get("id"), "number");
    assert.deepEqual(
      query.columns.map(({ name, type }) => [name, type]),
      [
        ["id", "number"],
        ["name", "string"],
      ],
    );
  });
});

test("falls back for RIGHT and FULL joins", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS_AND_TEAMS });
  await withSchema(root, async (schema) => {
    const right = await SqlFile.parse(
      "SELECT u.id, t.id AS team_id FROM users u RIGHT JOIN teams t ON t.id = u.team_id WHERE u.id = :id;",
      { fileName: join(root, "src/db/queries/right-join.sql"), schema },
    );
    assert.deepEqual(right.diagnostics, []);
    assert.equal(right.paramTypes.get("id"), "number");
    assert.deepEqual(
      right.columns.map(({ name, type }) => [name, type]),
      [
        ["id", "number | null"],
        ["team_id", "number | null"],
      ],
    );

    const full = await SqlFile.parse(
      "SELECT u.id, t.id AS team_id FROM users u FULL OUTER JOIN teams t ON t.id = u.team_id;",
      { fileName: join(root, "src/db/queries/full-join.sql"), schema },
    );
    assert.deepEqual(full.diagnostics, []);
    assert.deepEqual(
      full.columns.map(({ name, type }) => [name, type]),
      [
        ["id", "number | null"],
        ["team_id", "number | null"],
      ],
    );
  });
});

test("preserves named parameter order and widens conflicting inferred types", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const insert = await SqlFile.parse(
      "INSERT INTO users (name, age) VALUES (:name, :age), (@name, $age) RETURNING id;",
      { fileName: join(root, "src/db/queries/repeated-insert.sql"), schema },
    );
    assert.deepEqual(insert.diagnostics, []);
    assert.deepEqual(insert.paramNames, ["name", "age"]);
    assert.match(insert.preparedSql, /VALUES \(\?, \?\), \(\?, \?\)/);

    const conflict = await SqlFile.parse(
      "SELECT id FROM users WHERE id = :value AND name = @value;",
      { fileName: join(root, "src/db/queries/conflict.sql"), schema },
    );
    assert.deepEqual(conflict.diagnostics, []);
    assert.equal(
      conflict.paramTypes.get("value"),
      "null | string | number | ArrayBuffer | boolean | bigint | Uint8Array | Date",
    );
    assert.match(conflict.preparedSql, /id = \? AND name = \?/);
  });
});

test("rejects multiple statements and positional parameters", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const multiple = await SqlFile.parse("SELECT 1; SELECT 2;", {
      fileName: join(root, "src/db/queries/bad.sql"),
      schema,
    });
    assert.equal(multiple.diagnostics[0].code, 2002);

    const positional = await SqlFile.parse("SELECT * FROM users WHERE id = ?;", {
      fileName: join(root, "src/db/queries/bad.sql"),
      schema,
    });
    assert.equal(positional.diagnostics[0].code, 2002);
  });
});

test("rejects duplicate output names", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse("SELECT id, id FROM users;", {
      fileName: join(root, "src/db/queries/bad.sql"),
      schema,
    });
    assert.ok(
      query.diagnostics.some(
        (item) => item.code === 2003 && item.messageText.includes("Duplicate result column"),
      ),
    );
  });
});

test("directives override conservative inference and cardinality", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse(
      `-- @kerpa cardinality=one
       -- @kerpa param:id=string
       -- @kerpa column:total=number
       SELECT count(*) AS total FROM users WHERE id = :id;`,
      { fileName: join(root, "src/db/queries/count.sql"), schema },
    );
    assert.deepEqual(query.diagnostics, []);
    assert.equal(query.paramTypes.get("id"), "string");
    assert.equal(query.columns[0].type, "number");
    assert.equal(query.cardinality, "one");
  });
});

test("uses a warning and Value fallback for unknown expressions", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse("SELECT random() AS token FROM users;", {
      fileName: join(root, "src/db/queries/token.sql"),
      schema,
    });
    assert.equal(query.columns[0].type, "null | string | number | ArrayBuffer");
    assert.equal(query.diagnostics[0].severity, "warning");
    assert.equal(query.diagnostics[0].code, 2901);
    assert.match(
      query.diagnostics[0].messageText,
      /using null \| string \| number \| ArrayBuffer\./,
    );
  });
});

test("discovers nested queries and emits path-specific ambient modules", async () => {
  const root = project({
    "src/db/migrations/0001_users.sql": USERS,
    "src/db/queries/get-user.sql": "SELECT * FROM users WHERE id = :id;",
    "src/db/queries/admin/get-user.sql": "SELECT name FROM users;",
  });
  const queries = await Queries.discover({ root });
  try {
    assert.deepEqual(queries.check(), []);
    const declarations = ambientSource(queries.queries(), root);
    assert.match(declarations, /declare module "\*\/src\/db\/queries\/admin\/get-user\.sql"/);
    assert.match(declarations, /export interface AdminGetUserRow/);
    assert.match(declarations, /export interface GetUserParams/);
    assert.doesNotMatch(runtimeSource(queries.queries()[0]), /_params|_row/);
    assert.match(moduleSource(queries.queries()[0]), /readonly cardinality: "many"/);
  } finally {
    queries.close();
  }
});

test("reports query type-name collisions", async () => {
  const root = project({
    "src/db/migrations/0001_users.sql": USERS,
    "src/db/queries/get-user.sql": "SELECT 1;",
    "src/db/queries/get_user.sql": "SELECT 2;",
  });
  const queries = await Queries.discover({ root });
  try {
    assert.ok(queries.check().some((item) => item.code === 2006));
  } finally {
    queries.close();
  }
});

test("the Vite plugin resolves SQL imports to runtime query objects", async () => {
  const root = project({
    "src/db/migrations/0001_users.sql": USERS,
    "src/db/queries/get-user.sql": "SELECT * FROM users WHERE id = :id LIMIT 1;",
  });
  const plugin = sqlQueries({ root });
  await plugin.buildStart.call({ warn() {} });
  const id = plugin.resolveId("./db/queries/get-user.sql", join(root, "src/app.ts"));
  assert.ok(id.startsWith("\0kerpa-sql:"));
  assert.equal(plugin.resolveId("./db/migrations/0001_users.sql", join(root, "src/app.ts")), null);
  const loaded = await plugin.load(id);
  assert.match(loaded.code, /"cardinality":"maybeOne"/);
  assert.match(loaded.code, /"paramNames":\["id"\]/);
  assert.match(
    formatDiagnostics(
      [{ file: join(root, "bad.sql"), line: 2, column: 3, code: 2001, messageText: "bad" }],
      root,
    ),
    /^bad\.sql:2:3 \[2001\] bad$/,
  );
});

test("the content mapper speaks LSP framing and emits typed modules", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  const input = new PassThrough();
  const output = new PassThrough();
  const messages = [];
  output.on("data", (chunk) => messages.push(chunk));
  const mapper = new SqlMapper();
  mapper.run({ stdin: input, stdout: output });
  const body = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: 1 },
  });
  input.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
  await new Promise((resolve) => setImmediate(resolve));
  const response = JSON.parse(Buffer.concat(messages).toString("utf8").split("\r\n\r\n")[1]);
  assert.equal(response.result.diagnosticSource, "kerpa-sql");

  await mapper.onOpenProject();
  const transformed = await mapper.onTransform({
    fileName: join(root, "src/db/queries/get-user.sql"),
    content: "SELECT id, name FROM users WHERE id = :id;",
  });
  assert.match(transformed.text, /export interface GetUserParams/);
  assert.match(transformed.text, /id: number;/);

  const migration = await mapper.onTransform({
    fileName: join(root, "src/db/migrations/0001_users.sql"),
    content: USERS,
  });
  assert.deepEqual(migration.diagnostics, []);
  assert.equal(migration.text, "export {};\n");
  await mapper.onCloseProject();
  input.end();
});

test("loads schema.json without migrations, including composite primary keys", async () => {
  const root = project({
    "src/db/schema.json": JSON.stringify({
      tables: [
        {
          name: "membership",
          columns: [
            {
              name: "user_id",
              type: "INTEGER",
              affinity: "integer",
              nullable: false,
              primaryKey: true,
              default: null,
              autoIncrement: false,
            },
            {
              name: "team_id",
              type: "INTEGER",
              affinity: "integer",
              nullable: false,
              primaryKey: true,
              default: null,
              autoIncrement: false,
            },
            {
              name: "label",
              type: "VARCHAR(40)",
              affinity: "text",
              nullable: false,
              primaryKey: false,
              default: null,
              autoIncrement: false,
            },
          ],
          primaryKey: ["user_id", "team_id"],
          foreignKeys: [],
          uniques: [],
          indexes: [],
          strict: false,
          withoutRowid: false,
        },
      ],
    }),
  });
  await withSchema(root, async (schema) => {
    const columns = schema.prepare("SELECT user_id, team_id FROM membership;");
    assert.deepEqual(
      columns.map((column) => column.name),
      ["user_id", "team_id"],
    );
  });
});

test("infers view columns replayed from schema.json", async () => {
  const parsed = await new DdlReader(
    `${USERS}\nCREATE VIEW user_names AS SELECT id, name FROM users;`,
  ).read();
  const root = project({
    "src/db/schema.json": SchemaFingerprint.toJson(parsed),
  });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse("SELECT id, name FROM user_names WHERE id = :id;", {
      fileName: join(root, "src/db/queries/user-name.sql"),
      schema,
    });
    assert.deepEqual(query.diagnostics, []);
    assert.equal(query.paramTypes.get("id"), "number | null");
    assert.deepEqual(
      query.columns.map(({ name, type }) => [name, type]),
      [
        ["id", "number"],
        ["name", "string"],
      ],
    );
  });
});

test("uses configured SQL sources before a stale schema.json", async () => {
  const root = project({
    "schema.json": "not valid JSON",
    "db/base/001_users.sql": USERS,
    "db/extra/002_teams.sql": "CREATE TABLE teams (id INTEGER PRIMARY KEY);",
  });
  const schema = await SchemaContext.load({
    root,
    schemaFile: "schema.json",
    sql: ["db/base", "db/extra"],
  });
  try {
    assert.deepEqual(
      schema.prepare("SELECT * FROM users;").map((column) => column.name),
      ["id", "name", "age", "score", "data"],
    );
    assert.deepEqual(
      schema.prepare("SELECT * FROM teams;").map((column) => column.name),
      ["id"],
    );
  } finally {
    schema.close();
  }
});

test("loads a configured database in read-only mode", async () => {
  const root = project({});
  const source = new DatabaseSync(join(root, "source.sqlite3"));
  source.exec(USERS);
  source.close();

  const schema = await SchemaContext.load({ root, database: "source.sqlite3" });
  try {
    assert.deepEqual(
      schema.prepare("SELECT id, name FROM users;").map((column) => column.name),
      ["id", "name"],
    );
  } finally {
    schema.close();
  }
});

test("accepts Reylo-style casts after named parameters and strips them from the prepared SQL", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  await withSchema(root, async (schema) => {
    const query = await SqlFile.parse(
      `SELECT id, name FROM users
       WHERE id = :id::int
         AND name = :name::text
         AND age > :min::nullable(int)
         AND data = :payload::json('{"kind":"blob"}');`,
      { fileName: join(root, "src/db/queries/cast-user.sql"), schema },
    );

    assert.deepEqual(query.diagnostics, []);
    assert.deepEqual(query.paramNames, ["id", "name", "min", "payload"]);
    assert.match(query.preparedSql, /id = \?/);
    assert.doesNotMatch(query.preparedSql, /::/);
    assert.doesNotMatch(query.preparedSql, /nullable/);
    assert.doesNotMatch(query.preparedSql, /json\(/);
  });
});
