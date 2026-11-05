using Workerd = import "/workerd/workerd.capnp";

const desktop :Workerd.Config = (
  services = [ (name = "main", worker = .desktopWorker) ],

  sockets = [
    ( name = "http", address = "*:3005", http = (), service = "main" )
  ]
);

const desktopWorker :Workerd.Worker = (
  modules = [
    (name = "server", esModule = embed "build/server.js")
  ],
  compatibilityDate = "2026-01-20",
  bindings = [
    (name = "WORLD", text = "World")
  ]
);
