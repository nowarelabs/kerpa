// A platform `SqlClient` plus the typed helpers.
//
// Every method returns a Result. Database failures are mapped to RFC 9457
// problem documents, so callers never receive an exception.

import { BaseExecutor } from "./BaseExecutor.js";
import { Guard } from "./Guard.js";
import type { InStatement, ResultSet, SqlClient, SqlValue } from "./SqlTypes.js";
import type { Result } from "./types.js";

export class Database extends BaseExecutor {
  readonly client: SqlClient;
  private readonly guard: Guard;

  constructor(client: SqlClient, guard: Guard = Guard.standard) {
    super();
    this.client = client;
    this.guard = guard;
  }

  protected execute(sql: string, args: SqlValue[]): Promise<Result<ResultSet>> {
    return this.client.execute({ sql, args });
  }

  protected executeMultiple(sql: string): Promise<Result<void>> {
    return this.client.executeMultiple(sql);
  }

  /**
   * Runs the statements as one atomic batch. Prefer this over issuing the
   * statements one at a time when they must all succeed or all roll back.
   */
  batch(stmts: Array<InStatement>): Promise<Result<Array<ResultSet>>> {
    return this.client.batch(stmts);
  }

  close(): void {
    this.client.close();
  }

  get closed(): boolean {
    return this.client.closed;
  }

  /** Runs an operation against this database and maps throws to a failure. */
  attempt<T>(operation: (db: Database) => Promise<Result<T>>): Promise<Result<T>> {
    return this.guard.settle(() => operation(this));
  }
}
