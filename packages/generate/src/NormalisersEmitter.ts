// The normaliser implementations every generated table refers to.
//
// `NormaliserRegistry.builtIn` already carries text, email, sku and phone, so
// the common case needs no entries. A project with its own tag gets a
// placeholder it can implement in one place instead of in every table.

import { ConfigResolver } from "./ConfigResolver.js";
import { Emitter } from "./Emitter.js";
import { Naming } from "./Naming.js";
import type { GeneratedFile } from "./types.js";

const BUILT_IN = new Set(["text", "email", "sku", "phone"]);

export class NormalisersEmitter extends Emitter {
  emit(): GeneratedFile[] {
    const used = new Set<string>();
    for (const table of ConfigResolver.included(this.config)) {
      for (const column of table.columns) {
        const tag = this.config.normaliser(table, column);
        if (tag !== null && tag !== undefined) used.add(tag);
      }
    }

    const custom = [...used].filter((tag) => !BUILT_IN.has(tag)).sort();
    const body =
      custom.length === 0
        ? "NormaliserRegistry.builtIn"
        : `NormaliserRegistry.builtIn.extend({
${custom
  .map((tag) => `  ${Naming.quoteKey(tag)}: (value) => value, // TODO: implement "${tag}".`)
  .join("\n")}
})`;

    const content = `${this.banner("Normaliser implementations. Created once; this file is never overwritten.")}import { NormaliserRegistry } from "${this.config.backendImport}";

/**
 * The tag implementations every generated table refers to.
 *
 * Bind application rules here, for example a default country code for
 * \`phone\`, or a normaliser this project registered in \`kerpa.config.ts\`.
 */
export const normalisers = ${body};
`;

    return [{ path: this.config.layout.normalisersFile, content, mode: "create" }];
  }
}
