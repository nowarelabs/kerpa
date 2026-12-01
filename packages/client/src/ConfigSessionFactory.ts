// A session factory driven by `/config.json`.
//
// The application owns the socket: `connect(url)` returns one `RpcSession`.
// This class only decides which URL to connect to and turns a missing config or
// a failed connect into the transport error `RpcClient` already understands.

import { RpcConnectionError } from "@kerpa/rpc/errors";
import type { RpcSession, RpcSessionFactory } from "@kerpa/rpc/types";

import type { ConfigSource } from "./ConfigSource.js";

/** Open one transport session for a backend URL. */
export type SessionConnector = (url: string) => RpcSession;

export class ConfigSessionFactory implements RpcSessionFactory {
  readonly #config: ConfigSource;
  readonly #connect: SessionConnector;
  readonly #fallback?: string;

  constructor(config: ConfigSource, connect: SessionConnector, fallback?: string) {
    this.#config = config;
    this.#connect = connect;
    this.#fallback = fallback;
  }

  async open(): Promise<RpcSession> {
    const config = await this.#config.load();
    const url = config?.backendUrl ?? this.#fallback;
    if (url === undefined || url === "") throw new RpcConnectionError("config.json");

    try {
      return this.#connect(url);
    } catch (error) {
      throw new RpcConnectionError(url, error);
    }
  }
}
