// @kerpa/client
//
// Browser-side conventions every Kerpa app repeats: discover the backend from
// `/config.json`, open one routed session, call table operations through a
// typed client, and wake an element when its data source changes.
//
// The package never imports a socket library. The application supplies one
// `connect(url)` function; Cap'n Web, WebSocket, HTTP or an in-process double
// all satisfy it.

export { ConfigSource, type AppConfig } from "./ConfigSource.js";
export { ConfigSessionFactory, type SessionConnector } from "./ConfigSessionFactory.js";
export { PathRouter, type PathHandler } from "./PathRouter.js";
export { RoutedSession, type DisposableRoot } from "./RoutedSession.js";
export { RemoteRecords, type ClientInvoker } from "./RemoteRecords.js";
export { liveUpdates, type LiveSource } from "./liveUpdates.js";
export { togglePanel, revealDetailPanel, type PanelState } from "./Panels.js";
export {
  ClientSchema,
  type ClientSchemaOptions,
  type MigrateResult,
  type SchemaUpgrade,
  type VersionStorage,
} from "./SchemaVersion.js";
