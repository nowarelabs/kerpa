// The single reach into the backend.
//
// `@kerpa/client` owns config discovery, the routed Cap'n Web session and the
// dotted-path table. This file declares the fallback URL: the shell serves the
// bundle and the API on one origin, so local-first means same-origin.

import { ConfigSessionFactory, ConfigSource, PathRouter, RoutedSession } from "@kerpa/client";
import { RpcClient } from "@kerpa/rpc";
import { newWebSocketRpcSession } from "capnweb";

import type { GeneratedApi } from "../api.generated.ts";
import { createPathRouter } from "../client/router.generated.ts";
import { Client } from "../client.ts";

type Root = GeneratedApi & { [Symbol.dispose](): void };

const scheme = location.protocol === "https:" ? "wss" : "ws";
const fallback = `${scheme}://${location.host}/api`;
const routes = createPathRouter() as unknown as PathRouter<Root>;

const sessions = new ConfigSessionFactory(
  new ConfigSource(),
  (url) => new RoutedSession(newWebSocketRpcSession<GeneratedApi>(url) as unknown as Root, routes),
  fallback,
);

export const rpc = new RpcClient({ sessions, timeoutMs: 8000 });
export const client = new Client(rpc);
