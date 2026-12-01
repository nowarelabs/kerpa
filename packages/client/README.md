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
