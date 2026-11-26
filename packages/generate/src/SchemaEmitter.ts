// The canonical schema module.
//
// It is the one generated file every other generated module can be traced
// back to, and it is plain data, so a runtime can compare it with `schema.json`
// without importing the generator.

import { Emitter } from "./Emitter.js";
import type { GeneratedFile } from "./types.js";

export class SchemaEmitter extends Emitter {
  emit(): GeneratedFile[] {
    const content = `${this.banner("The canonical schema every other generated file derives from.")}import type { Schema } from "@kerpa/schema";

export const schemaFingerprint = ${JSON.stringify(this.config.schema.fingerprint)};

export const schema: Schema = ${JSON.stringify(this.config.schema, null, 2)};
`;

    return [{ path: this.config.layout.schemaFile, content }];
  }
}
