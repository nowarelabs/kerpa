using Workerd = import "/workerd/workerd.capnp";

const backend :Workerd.Config = (
  services = [ (name = "main", worker = .backendWorker) ],

  sockets = [
    ( name = "http", address = "*:3002", http = (), service = "main" )
  ]
);

const backendWorker :Workerd.Worker = (
  modules = [
    (name = "server", esModule = embed "build/server.js")
  ],
  compatibilityDate = "2026-01-20",
  bindings = [
    (name = "WORLD", text = "World")
  ]
);
