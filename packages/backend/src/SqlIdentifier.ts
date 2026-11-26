// Quoting of schema identifiers.

export class SqlIdentifier {
  private static readonly PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

  /**
   * Quotes a schema identifier. Callers only pass names read from generated
   * table metadata, and caller-supplied column names are checked against that
   * metadata first, so this is a last-resort programmer-error guard.
   */
  static quote(name: string): string {
    if (!SqlIdentifier.PATTERN.test(name)) {
      throw new Error(`invalid SQL identifier: ${JSON.stringify(name)}`);
    }
    return `"${name}"`;
  }
}
