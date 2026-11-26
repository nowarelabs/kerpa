// Canonical JSON and the fingerprint over it.
//
// A fingerprint lets generated files state which schema produced them.

import { Fnv1a64 } from "./Fnv1a64Bit.js";
import { SchemaNormalizer } from "./SchemaNormalizer.js";
import type { Schema, SchemaBody } from "./types.js";

export class SchemaFingerprint {
  static canonicalJson(body: SchemaBody): string {
    return JSON.stringify(SchemaNormalizer.normalise(body), null, 2);
  }

  /** A stable, non-cryptographic fingerprint of the canonical schema. */
  static of(body: SchemaBody): string {
    return `fnv1a64:${Fnv1a64.hash(SchemaFingerprint.canonicalJson(body))}`;
  }

  /** Normalises and stamps a schema body. */
  static stamp(body: SchemaBody): Schema {
    const normalised = SchemaNormalizer.normalise(body);
    return {
      tables: normalised.tables,
      fingerprint: SchemaFingerprint.of(normalised),
    };
  }

  /** The committed JSON form: canonical tables plus the fingerprint that produced them. */
  static toJson(body: SchemaBody): string {
    return `${JSON.stringify(SchemaFingerprint.stamp(body), null, 2)}\n`;
  }
}
