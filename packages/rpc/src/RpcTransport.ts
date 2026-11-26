// The network-backed transport.
//
// `BaseTransport` already owns command concurrency. This subclass gives a page
// one shared client, so every command reaches the same lazy session and no
// command opens a socket of its own.

import { BaseTransport } from "@kerpa/core";

import type { RpcClient } from "./RpcClient.js";

export interface RpcContext {
  readonly client: RpcClient;
}

export class RpcTransport extends BaseTransport<RpcContext> {
  readonly client: RpcClient;

  constructor(client: RpcClient) {
    super({ client });
    this.client = client;
  }
}
