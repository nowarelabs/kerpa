using Workerd = import "/workerd/workerd.capnp";

const cloud :Workerd.Config = (
  services = [ (name = "main", worker = .cloudWorker) ],

  sockets = [
    ( name = "http", address = "*:3000", http = (), service = "main" )
  ]
);

const cloudWorker :Workerd.Worker = (
  modules = [
    (name = "server", esModule = embed "build/server.js")
  ],
  compatibilityDate = "2026-01-20"
);
