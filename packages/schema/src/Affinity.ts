// SQLite column affinity, following the rules in the SQLite documentation.
//
// The declared type is kept for display, but generation and introspection both
// agree on a small affinity set so `INTEGER`, `BIGINT` and `INT` behave the
// same way.

import type { SqlAffinity } from "./types.js";

export class Affinity {
  static of(declaredType: string, strict = false): SqlAffinity {
    const type = declaredType.toUpperCase();
    if (strict && type.trim() === "ANY") return "any";

    if (type.includes("INT")) return "integer";
    if (type.includes("CHAR") || type.includes("CLOB") || type.includes("TEXT")) return "text";
    if (type.includes("BLOB") || type.trim() === "") return "blob";
    if (type.includes("REAL") || type.includes("FLOA") || type.includes("DOUB")) return "real";
    return "numeric";
  }
}
