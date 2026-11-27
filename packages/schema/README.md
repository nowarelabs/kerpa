# `@kerpa/schema`

One canonical model of a SQLite schema, shared by the generator, the relation
graph and `kerpa db`.

Every behaviour is a class, one per file. Each source is a `SchemaReader`
subclass, so a parsed migration, an introspected database and a committed JSON
file all end in the same canonical, fingerprinted form.

## Readers

| Reader             | Source                                                                   |
| ------------------ | ------------------------------------------------------------------------ |
| `DdlReader`        | `CREATE TABLE`, `CREATE INDEX`, `DROP` and `ALTER TABLE` from migrations |
| `DatabaseReader`   | A live database through any `SchemaSource`                               |
| `SqliteFileReader` | A SQLite file through `node:sqlite`, opened read-only                    |
| `JsonReader`       | The committed `schema.json`, rejected when its fingerprint is stale      |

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
`DatabaseReader` uses `sqlite_master`, `PRAGMA table_info`,
`foreign_key_list`, `index_list` and `index_info`; the same code drives a test
double, `node:sqlite` or an HTTP SQL endpoint.

`DdlReader` ignores views, triggers and data statements. It is the portable
fallback for CI and for projects without a migrated database.

## Model

`Schema` is deterministic: tables are sorted by name, columns keep their declared
order, and constraints are sorted. `SchemaFingerprint.of()` hashes that canonical
form, so a generated module can state exactly which schema produced it.

`SchemaLookup` finds tables and columns by name, and `SchemaNormalizer` is the
single place canonical ordering is defined.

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
