// `client.js`, `index.html` and `tailwind.css` are workerd `text` modules
// injected by workerd.capnp; Vite leaves the imports external.
import { newWorkersRpcResponse } from "capnweb";
import clientJs from "client.js";
import indexHtml from "index.html";
import tailwindCss from "tailwind.css";

import type { Env } from "../shared/types.ts";

import { ApiImpl } from "./api.ts";
import { DOCS_PATH, serveDocs } from "./docs.ts";

const NO_STORE = { "cache-control": "no-store" };

function notFound(): Response {
  return new Response("Not found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8", ...NO_STORE },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = decodeURIComponent(url.pathname);

    if (pathname === "/api") {
      return newWorkersRpcResponse(request, new ApiImpl());
    }

    // TypeDoc pages use relative URLs (assets/main.js, interfaces/Api.html), so
    // /docs must end in a slash for them to resolve under /docs/.
    if (pathname === "/docs") {
      const redirect = new URL(url);
      redirect.pathname = DOCS_PATH;
      return Response.redirect(redirect.toString(), 308);
    }

    if (pathname.startsWith(DOCS_PATH)) {
      return serveDocs(pathname) ?? notFound();
    }

    switch (pathname) {
      case "/":
        return new Response(indexHtml, {
          headers: { "content-type": "text/html; charset=utf-8", ...NO_STORE },
        });

      case "/client.js":
        return new Response(clientJs, {
          headers: {
            "content-type": "text/javascript; charset=utf-8",
            ...NO_STORE,
          },
        });

      case "/tailwind.css":
        return new Response(tailwindCss, {
          headers: { "content-type": "text/css; charset=utf-8", ...NO_STORE },
        });

      case "/config.json":
        return Response.json({ backendUrl: env.BACKEND_URL }, { headers: NO_STORE });

      case "/healthz":
        return new Response("ok\n", {
          headers: { "content-type": "text/plain; charset=utf-8", ...NO_STORE },
        });

      default:
        return notFound();
    }
  },
};
