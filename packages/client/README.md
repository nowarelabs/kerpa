# `@kerpa/client`

Browser-side conventions every Kerpa app repeats: discover the backend from
`/config.json`, open one routed session, call table operations through a typed
client, and wake an element when its data source changes.

The package never imports a socket library. The application supplies one
`connect(url)` function; Cap'n Web, WebSocket, HTTP or an in-process double all
satisfy it.

```ts
import {
  ConfigSessionFactory,
  ConfigSource,
  PathRouter,
  RoutedSession,
  RemoteRecords,
} from "@kerpa/client";
import { RpcClient } from "@kerpa/rpc";
import { newWebSocketRpcSession } from "capnweb";

const routes = new PathRouter<RootApi>()
  .route("auth.directory", (root) => root.auth().directory())
  .route("store.dataset", (root, [input]) => root.store(input.storeId).dataset());

const sessions = new ConfigSessionFactory(
  new ConfigSource(),
  (url) => new RoutedSession(newWebSocketRpcSession<RootApi>(url), routes),
);

const rpc = new RpcClient({ sessions });
const tables = new RemoteRecords(rpc);

await tables.query("products", { storeId });
```

## Pieces

| Export                                           | Purpose                                                    |
| ------------------------------------------------ | ---------------------------------------------------------- |
| `ConfigSource`, `AppConfig`                      | Cache `/config.json` for the page lifetime                 |
| `ConfigSessionFactory`, `SessionConnector`       | Turn a backend URL into one session                        |
| `PathRouter`, `PathHandler`                      | Map a dotted path to one call on the root                  |
| `RoutedSession`, `DisposableRoot`                | Adapt a socket root to `RpcSession`                        |
| `RemoteRecords`, `ClientInvoker`                   | The conventional query/create/update/upsert/delete surface |
| `liveUpdates`, `LiveSource`                      | Queue an element update when a source changes              |
| `togglePanel`, `revealDetailPanel`, `PanelState` | Center/side panel visibility                               |
| `ClientSchema`, `SchemaUpgrade`                  | Record the hydrated schema version and run upgrades         |

## Offline schema upgrades

```ts
import { ClientSchema } from "@kerpa/client";

const schema = new ClientSchema({
  version: 2,
  upgrades: [
    {
      version: 2,
      describe: "Drop cached line items from the old shape",
      run: () => localStorage.removeItem("kerpa:cart"),
    },
  ],
});

await schema.migrate(serverSchemaVersion);
```

`ClientSchema` stores the last reconciled version, runs only the upgrades
needed to reach the server's version in ascending order, and keeps upgrades
away from a rollback. Use it before trusting any cache hydrated under the old
schema.
