using Workerd = import "/workerd/workerd.capnp";

const db :Workerd.Config = (
  services = [ (name = "main", worker = .dbWorker) ],

  sockets = [
    ( name = "http", address = "*:3004", http = (), service = "main" )
  ]
);

const dbWorker :Workerd.Worker = (
  modules = [
    (name = "server", esModule = embed "build/server.js")
  ],
  compatibilityDate = "2026-01-20",
  bindings = [
    (name = "WORLD", text = "World")
  ]
);
