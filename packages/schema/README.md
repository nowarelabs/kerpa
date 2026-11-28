# `@kerpa/schema`

One canonical model of a SQLite schema, shared by the generator, the relation
graph and `kerpa db`.

Every behaviour is a class, one per file. Each source is a `SchemaReader`
subclass, so a parsed migration, an introspected database and a committed JSON
file all end in the same canonical, fingerprinted form.

## Readers

| Reader             | Source                                                                  |
| ------------------ | ----------------------------------------------------------------------- |
| `DdlReader`        | `CREATE TABLE`, `CREATE INDEX`, `CREATE VIEW`, `DROP` and `ALTER TABLE` |
| `DatabaseReader`   | A live database through any `SchemaSource`                              |
| `SqliteFileReader` | A SQLite file through `node:sqlite`, opened read-only                   |
| `JsonReader`       | The committed `schema.json`, rejected when its fingerprint is stale     |

```ts
import { readFile } from "node:fs/promises";

import { DdlReader, JsonReader, SqliteFileReader } from "@kerpa/schema";

const files = [
  { name: "001_init.sql", sql: await readFile("src/db/migrations/001_init.sql", "utf8") },
];
const schema = await DdlReader.fromFiles(files).read();
const live = await new SqliteFileReader("app.db").read();
const committed = await new JsonReader(await readFile("src/db/schema.json", "utf8")).read();
```

`SchemaSource` is anything that answers a read-only query, synchronously or not.
`DatabaseReader` uses `sqlite_master`, `PRAGMA table_xinfo`,
`foreign_key_list`, `index_list` and `index_info`; the same code drives a test
double, `node:sqlite` or an HTTP SQL endpoint.

`DdlReader` ignores triggers and data statements. Views retain their complete
`CREATE VIEW` SQL, and explicit indexes retain theirs so expression indexes and
partial-index predicates survive committed-schema replay.

## Model

`Schema` is deterministic: tables are sorted by name, columns keep their declared
order, and constraints are sorted. `SchemaFingerprint.of()` hashes that canonical
form, so a generated module can state exactly which schema produced it.

`SchemaLookup` finds tables and columns by name, and `SchemaNormalizer` is the
single place canonical ordering is defined. SQL formatting is normalised without
changing string literals or object-name case.

## Replay

`schemaDdl(schema)` turns committed JSON back into executable SQLite statements.
It preserves declared types, primary keys, `AUTOINCREMENT`, nullability,
defaults, generated expressions, `UNIQUE` and foreign-key constraints, table
options, explicit indexes, and views:

```ts
import { JsonReader, schemaDdl } from "@kerpa/schema";

const schema = await new JsonReader(json).read();
for (const statement of schemaDdl(schema)) {
  sqlite.exec(statement);
}
```

Raw index and view SQL is retained so expression indexes and partial predicates
are not reduced to lossy column lists. Stored DDL and default/generated
expressions are validated before replay; malformed or multi-statement metadata
is rejected rather than executed. Older JSON that lacks raw index SQL can still
be replayed when its structured columns fully describe the index.

STRICT tables preserve `ANY` affinity. Primary-key nullability follows SQLite's
table context: an exact single `INTEGER PRIMARY KEY` on a rowid table is filled
by SQLite; ordinary non-integer and composite keys may allow `NULL`; STRICT and
`WITHOUT ROWID` primary keys are implicitly non-null.

## Relations

`new RelationGraph(schema)` turns foreign keys into an undirected graph.
`belongsTo` and `hasMany` are keyed by table, and `findPath(from, to)` returns
the shortest chain as `RelationStep[]`; each step records whether it was
traversed against the declared direction, which is what a `has_many :through`
query needs.

## Checking

Configure the source in `kerpa.config.ts`:

```ts
import { defineConfig } from "@kerpa/cli";

export default defineConfig({
  schema: {
    json: "src/db/schema.json",
    sql: ["src/db/migrations"],
    // database: "app.db",
  },
});
```

```bash
kerpa db schema
kerpa db check
```

`new SchemaDiffer(committed).compare(actual)` produces line-oriented differences.
`kerpa db check` uses it to prove that the committed `schema.json` and the
configured source still describe the same tables.

Migrations are the reviewable source; a migrated database is the accurate
source. `kerpa db check` compares both, so a parser gap is visible instead of
silent.
