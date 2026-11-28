import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";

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
    assert.deepEqual(query.columns.map(({ name, type }) => [name, type]), [
      ["id", "number"],
      ["display_name", "string"],
      ["next_age", "number | null"],
      ["fallback", "string"],
    ]);
    assert.equal(query.cardinality, "maybeOne");
    assert.match(query.preparedSql, /id = \? AND name = \? AND id = \?/);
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
    assert.deepEqual(query.columns.map((column) => column.type), ["number", "string", "number | null"]);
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
    assert.deepEqual(query.columns.map(({ name, type }) => [name, type]), [
      ["id", "number"],
      ["name", "string"],
      ["label", "string"],
    ]);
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
    assert.deepEqual(query.columns.map(({ name, type }) => [name, type]), [
      ["id", "number"],
      ["name", "string"],
    ]);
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
    assert.deepEqual(query.columns.map(({ name, type }) => [name, type]), [
      ["id", "number"],
      ["name", "string"],
      ["team_id", "number | null"],
      ["team_name", "string | null"],
      ["team_count", "number | null"],
    ]);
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
    const query = await SqlFile.parse(
      "SELECT id FROM missing_table WHERE id = :id;",
      { fileName: join(root, "src/db/queries/missing.sql"), schema },
    );

    assert.ok(query.diagnostics.some((item) => item.code === 2001 && item.messageText.includes("missing_table")));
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
    assert.ok(query.diagnostics.some((item) => item.code === 2003 && item.messageText.includes("Duplicate result column")));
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
  assert.match(formatDiagnostics([{ file: join(root, "bad.sql"), line: 2, column: 3, code: 2001, messageText: "bad" }], root), /^bad\.sql:2:3 \[2001\] bad$/);
});

test("the content mapper speaks LSP framing and emits typed modules", async () => {
  const root = project({ "src/db/migrations/0001_users.sql": USERS });
  const input = new PassThrough();
  const output = new PassThrough();
  const messages = [];
  output.on("data", (chunk) => messages.push(chunk));
  const mapper = new SqlMapper();
  mapper.run({ stdin: input, stdout: output });
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: 1 } });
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
      tables: [{
        name: "membership",
        columns: [
          { name: "user_id", type: "INTEGER", affinity: "integer", nullable: false, primaryKey: true, default: null, autoIncrement: false },
          { name: "team_id", type: "INTEGER", affinity: "integer", nullable: false, primaryKey: true, default: null, autoIncrement: false },
          { name: "label", type: "VARCHAR(40)", affinity: "text", nullable: false, primaryKey: false, default: null, autoIncrement: false },
        ],
        primaryKey: ["user_id", "team_id"],
        foreignKeys: [],
        uniques: [],
        indexes: [],
        strict: false,
        withoutRowid: false,
      }],
    }),
  });
  await withSchema(root, async (schema) => {
    const columns = schema.prepare("SELECT user_id, team_id FROM membership;");
    assert.deepEqual(columns.map((column) => column.name), ["user_id", "team_id"]);
  });
});
