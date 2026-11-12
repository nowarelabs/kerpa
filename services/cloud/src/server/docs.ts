// TypeDoc emits a multi-file site into build/docs. Vite inlines every file as a
// raw string at build time, so `workerd compile` can package the docs into the
// final self-contained binary.
//
// workerd has no static-file service for embedded modules: its `disk` service
// reads from disk at runtime and leaves Content-Type to the caller. So this
// module owns the small amount of routing needed to serve the inlined files.

const SOURCE_PREFIX = "../../build/docs/";

export const DOCS_PATH = "/docs/";

const files = import.meta.glob<string>("../../build/docs/**/*.{html,css,js,json,svg}", {
  query: "?raw",
  import: "default",
  eager: true,
});

const CONTENT_TYPES: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

const pages = new Map(
  Object.entries(files).map(([source, body]) => [source.slice(SOURCE_PREFIX.length), body]),
);

/**
 * Resolves a path below `/docs/` to the inlined TypeDoc page at that path.
 * Directory-style paths fall back to `index.html`. Returns `undefined` when the
 * path is not part of the generated site.
 */
export function serveDocs(pathname: string): Response | undefined {
  let file = pathname.slice(DOCS_PATH.length);
  if (file === "" || file.endsWith("/")) file += "index.html";

  const body = pages.get(file);
  if (body === undefined) return undefined;

  const extension = file.slice(file.lastIndexOf("."));
  return new Response(body, {
    headers: {
      "content-type": CONTENT_TYPES[extension] ?? "application/octet-stream",
      "cache-control": "no-store",
    },
  });
}
