// The page's network-mutation capability.
//
// Replaces the hand-rolled `BaseRpc`/`BaseMutation` pair: core's
// `BaseTransport` owns concurrency policy, and the context carries the two
// services a command needs.

import { BaseTransport } from "@kerpa/core";

import type { KerpaRpc } from "./api.ts";
import type { KerpaSession } from "./session.ts";

/** Services a command may reach through its transport. */
export interface KerpaContext {
  readonly rpc: KerpaRpc;
  readonly session: KerpaSession;
}

export class KerpaTransport extends BaseTransport<KerpaContext> {}

/** Build the transport a page hands to `page.do()`. */
export function transportFor(session: KerpaSession): KerpaTransport {
  return new KerpaTransport({ rpc: session.rpc, session });
}
