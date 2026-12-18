// The created-once Durable Object API facade.
//
// `app-api.generated.ts` holds the transport root and delegates policy to
// `src/policy`. This thin wrapper is where a project adds getters or overrides
// without touching generated code.

import { Emitter } from "./Emitter.js";
import { Paths } from "./Paths.js";
import type { GeneratedFile } from "./types.js";

export class AppApiIndexEmitter extends Emitter {
  emit(): GeneratedFile[] {
    const generated = Paths.relativeSpecifier(
      this.config.layout.appApiIndexFile,
      this.config.layout.appApiFile,
    );
    const content = `// The project-owned Durable Object API facade.
//
// \`app-api.generated.ts\` carries the generated Cap'n Web root and delegates
// domain policy to \`src/policy\`. Add getters or overrides here; this file is
// created once and never overwritten.

import { GeneratedApi } from ${JSON.stringify(generated)};

export class Api extends GeneratedApi {}
`;
    return [{ path: this.config.layout.appApiIndexFile, content, mode: "create" }];
  }
}
