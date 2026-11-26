// The project-owned API client.
//
// `client.generated.ts` carries one table client per queryable table and is
// rewritten by `kerpa generate`. Add use-case or cell calls here; this file is
// created once and never overwritten.

import { Emitter } from "./Emitter.js";
import type { GeneratedFile } from "./types.js";

export class ClientIndexEmitter extends Emitter {
  emit(): GeneratedFile[] {
    const content = `// The project-owned API client.
//
// \`client.generated.ts\` carries one table client per queryable table and is
// rewritten by \`kerpa generate\`. Add use-case or cell calls here; this file is
// created once and never overwritten.

import { GeneratedClient } from "./client.generated.ts";

export class Client extends GeneratedClient {}
`;

    return [{ path: this.config.layout.clientIndexFile, content, mode: "create" }];
  }
}
