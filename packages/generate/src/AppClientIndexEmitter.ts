// The created-once app client wrapper.
//
// `app-client.generated.ts` is rewritten by `kerpa generate`. Add helper
// methods or domain-specific calls here; this file is never overwritten.

import { Emitter } from "./Emitter.js";
import { Paths } from "./Paths.js";
import type { GeneratedFile } from "./types.js";

export class AppClientIndexEmitter extends Emitter {
  emit(): GeneratedFile[] {
    const generated = Paths.relativeSpecifier(
      this.config.layout.appClientIndexFile,
      this.config.layout.appClientFile,
    );
    const content = `// The project-owned app client.
//
// \`app-client.generated.ts\` carries the generated calls and is rewritten by
// \`kerpa generate\`. Add helpers here; this file is created once and never
// overwritten.

import { GeneratedAppClient } from ${JSON.stringify(generated)};

export class AppClient extends GeneratedAppClient {}
`;
    return [{ path: this.config.layout.appClientIndexFile, content, mode: "create" }];
  }
}
