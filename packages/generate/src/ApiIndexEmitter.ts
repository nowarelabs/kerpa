// The project-owned API facade.
//
// `api.generated.ts` carries one getter per table and is rewritten by
// `kerpa generate`. Add use-case and cell getters here; this file is created
// once and never overwritten.

import { Emitter } from "./Emitter.js";
import type { GeneratedFile } from "./types.js";

export class ApiIndexEmitter extends Emitter {
  emit(): GeneratedFile[] {
    const content = `// The project-owned API facade.
//
// \`api.generated.ts\` carries one getter per table and is rewritten by
// \`kerpa generate\`. Add use-case and cell getters here; this file is created
// once and never overwritten.

import { GeneratedApi } from "./api.generated.ts";

export class Api extends GeneratedApi {}
`;

    return [{ path: this.config.layout.apiIndexFile, content, mode: "create" }];
  }
}
