// The base of every way to obtain a schema.
//
// A reader knows one thing: where a schema body comes from. Subclasses
// implement `load()`; the base class does the rest, so every source ends in the
// same canonical, fingerprinted form.

import { SchemaFingerprint } from "./SchemaFingerprint.js";
import type { Schema, SchemaBody } from "./types.js";

export abstract class SchemaReader {
  /** The raw body from this source, before normalising or stamping. */
  abstract load(): SchemaBody | Promise<SchemaBody>;

  /** The canonical schema: loaded, verified, normalised and fingerprinted. */
  async read(): Promise<Schema> {
    const schema = SchemaFingerprint.stamp(await this.load());
    this.verify(schema);
    return schema;
  }

  /** Hook for sources that carry a claim to check, such as a stored fingerprint. */
  protected verify(_schema: Schema): void {}
}
