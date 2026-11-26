// Reads the schema of a SQLite database file without opening it for writing.

import { DatabaseReader } from "./DatabaseReader.js";
import { SchemaReader } from "./SchemaReader.js";
import { SqliteDatabase } from "./SqliteDatabase.js";
import type { SchemaBody } from "./types.js";

export class SqliteFileReader extends SchemaReader {
  constructor(private readonly path: string) {
    super();
  }

  override load(): Promise<SchemaBody> {
    return SqliteDatabase.use(this.path, (db) => new DatabaseReader(db).load());
  }
}
