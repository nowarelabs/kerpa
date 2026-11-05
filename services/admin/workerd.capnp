using Workerd = import "/workerd/workerd.capnp";

const admin :Workerd.Config = (
  services = [ (name = "main", worker = .adminWorker) ],

  sockets = [
    ( name = "http", address = "*:3000", http = (), service = "main" )
  ]
);

const adminWorker :Workerd.Worker = (
  modules = [
    (name = "server", esModule = embed "build/server.js")
  ],
  compatibilityDate = "2026-01-20",
  bindings = [
    (name = "WORLD", text = "World")
  ]
);
