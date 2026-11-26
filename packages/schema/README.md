# `@kerpa/schema`

One canonical model of a SQLite schema, shared by the generator, the type
emitter, the relation graph and `kerpa db`.

## Sources

- `introspectSchema(queryable)` reads a live SQLite database through
  `sqlite_master`, `PRAGMA table_info`, `foreign_key_list`, `index_list` and
  `table_list`. Any object with `all(sql)` can be the source.
- `readSqliteSchema(path)` adapts `node:sqlite`. It throws with code
  `SQLITE_UNAVAILABLE` when the runtime does not ship that module.
- `parseSchema(sql)` reads `CREATE TABLE`, `CREATE INDEX`, `DROP TABLE`,
  `DROP INDEX` and the common `ALTER TABLE` forms from migrations. Views,
  triggers and data statements are ignored. It is the portable fallback for
  projects that do not keep a migrated database on disk.
- `parseSchemaJson(text)` reads the committed canonical JSON.

## Model

`Schema` is deterministic: tables are sorted by name, columns keep their declared
order, and constraints are sorted. `fingerprintSchema()` hashes that canonical
form, so a generated module can state exactly which schema produced it.

`buildRelationGraph(schema)` turns foreign keys into an undirected graph and
`findRelationPath(graph, from, to)` returns the shortest chain, which is the
schema-level equivalent of `has_many :through`.

## Why both parser and introspector

Migrations are the reviewable source; a migrated database is the accurate
source. The parser makes the tool usable in CI without native SQLite, and the
introspector makes it accurate when a migration uses syntax the parser does not
model. `kerpa db check` can compare the two when both exist.
