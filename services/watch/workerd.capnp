# workerd configuration for watch.
#
# Serves the HTML shell, the bundled client and the compiled Tailwind
# stylesheet. All three are injected as text modules at startup, so the files
# must exist in `build/` (or `src/`) before `workerd serve` runs. The TypeDoc
# site is inlined into build/server.js by Vite instead, so `workerd compile`
# can bake it into a single self-contained binary.
#
# The socket address is only a default; the `watch` launcher overrides it with
# --socket-addr so PORT is honoured.

using Workerd = import "/workerd/workerd.capnp";

const watch :Workerd.Config = (
  services = [ (name = "main", worker = .watchWorker) ],

  sockets = [
    ( name = "http", address = "*:3016", http = (), service = "main" )
  ]
);

const watchWorker :Workerd.Worker = (
  modules = [
    (name = "server", esModule = embed "build/server.js"),
    (name = "client.js", text = embed "build/client.js"),
    (name = "index.html", text = embed "build/index.html"),
    (name = "tailwind.css", text = embed "build/tailwind.css")
  ],
  compatibilityDate = "2026-01-20",
  bindings = [
    (name = "BACKEND_URL", text = "http://localhost:3004")
  ]
);
