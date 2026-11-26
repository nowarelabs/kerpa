// The project-owned registry entry point.
//
// `registry.generated.ts` is rewritten by `kerpa generate`. Add application
// services here, re-export them, or wrap the registry; this file is created
// once and never overwritten.

import { Emitter } from "./Emitter.js";
import type { GeneratedFile } from "./types.js";

export class RegistryIndexEmitter extends Emitter {
  emit(): GeneratedFile[] {
    const content = `// The project-owned registry entry point.
//
// \`registry.generated.ts\` is rewritten by \`kerpa generate\`. Add application
// services here, re-export them, or wrap the registry; this file is created
// once and never overwritten.

export * from "./registry.generated.ts";
`;

    return [{ path: this.config.layout.registryIndexFile, content, mode: "create" }];
  }
}
