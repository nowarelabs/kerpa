// The Worker entry for a Durable Object application.
//
// It exports every generated DO class, reads the workspace token from the
// request URL, and hands `/api` to the generated Cap'n Web root. The rest is
// static plumbing, so this file is rewritten on every generate.

import { AppShape } from "./AppShape.js";
import { Emitter } from "./Emitter.js";
import { Paths } from "./Paths.js";
import type { GeneratedFile, ResolvedConfig } from "./types.js";

export class DurableWorkerEmitter extends Emitter {
  constructor(
    config: ResolvedConfig,
    private readonly app: AppShape,
  ) {
    super(config);
  }

  emit(): GeneratedFile[] {
    const file = this.config.layout.serverEntryFile;
    const api = Paths.relativeSpecifier(file, this.config.layout.appApiIndexFile);
    const exports: Array<{ className: string; module: string }> = [];
    for (const entity of this.app.entities) {
      exports.push({
        className: entity.className,
        module: Paths.join(this.config.layout.doDir, `${entity.className}.ts`),
      });
    }
    const collectionClasses = [...new Set(this.app.collections.map((collection) => collection.className))];
    for (const className of collectionClasses) {
      exports.push({
        className,
        module: Paths.join(this.config.layout.doDir, `${className}.ts`),
      });
    }
    if (this.app.presence !== undefined) {
      exports.push({
        className: this.app.presence.className,
        module: Paths.join(this.config.layout.doDir, `${this.app.presence.className}.ts`),
      });
    }
    if (this.app.staging !== undefined) {
      exports.push({
        className: this.app.staging.className,
        module: Paths.join(this.config.layout.doDir, `${this.app.staging.className}.ts`),
      });
    }

    const reExports = exports
      .map(
        (entry) =>
          `export { ${entry.className} } from ${JSON.stringify(Paths.relativeSpecifier(file, entry.module))};`,
      )
      .join("\n");

    const content = `${this.banner("The Durable Object Worker entry. Regenerate instead of editing.")}import { newWorkersRpcResponse } from "capnweb";
import { Workspace } from "${this.config.backendImport}";

import { Api } from ${JSON.stringify(api)};

${reExports}

export default {
  async fetch(request: Request, _env: Cloudflare.Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api") {
      return await newWorkersRpcResponse(request, new Api(ctx, Workspace.fromUrl(url)));
    }

    if (url.pathname === "/healthz") {
      return Response.json({ ok: true });
    }

    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Cloudflare.Env>;
`;
    return [{ path: file, content }];
  }
}
