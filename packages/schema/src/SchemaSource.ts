// Anything that can answer a read-only SQL query, synchronously or not.
//
// The same introspection code drives `node:sqlite`, a test double or an HTTP
// SQL endpoint.

export interface SchemaSource {
  all<T = Record<string, unknown>>(sql: string): Promise<T[]> | T[];
}
