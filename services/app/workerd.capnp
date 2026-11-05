using Workerd = import "/workerd/workerd.capnp";

const app :Workerd.Config = (
  services = [ (name = "main", worker = .appWorker) ],

  sockets = [
    ( name = "http", address = "*:3001", http = (), service = "main" )
  ]
);

const appWorker :Workerd.Worker = (
  modules = [
    (name = "server", esModule = embed "build/server.js")
  ],
  compatibilityDate = "2026-01-20",
  bindings = [
    (name = "WORLD", text = "World")
  ]
);
