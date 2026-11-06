// `client.js`, `index.html` and `tailwind.css` are workerd `text` modules
// injected by workerd.capnp; Vite leaves the imports external.
import clientJs from "client.js";
import indexHtml from "index.html";
import tailwindCss from "tailwind.css";

interface Env {
  BACKEND_URL: string;
}

const NO_STORE = { "cache-control": "no-store" };

export default {
  fetch(request: Request, env: Env): Response {
    const url = new URL(request.url);

    switch (url.pathname) {
      case "/":
        return new Response(indexHtml, {
          headers: { "content-type": "text/html; charset=utf-8", ...NO_STORE },
        });

      case "/client.js":
        return new Response(clientJs, {
          headers: { "content-type": "text/javascript; charset=utf-8", ...NO_STORE },
        });

      case "/tailwind.css":
        return new Response(tailwindCss, {
          headers: { "content-type": "text/css; charset=utf-8", ...NO_STORE },
        });

      case "/config.json":
        return Response.json(
          { backendUrl: env.BACKEND_URL },
          { headers: NO_STORE },
        );

      case "/healthz":
        return new Response("ok\n", {
          headers: { "content-type": "text/plain; charset=utf-8", ...NO_STORE },
        });

      default:
        return new Response("Not found", { status: 404, headers: NO_STORE });
    }
  },
};
