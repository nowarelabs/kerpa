// The extensions shell element.
//
// The shell owns both of its async reads as core queries and reads them through
// least-privilege handles: `BaseLoader` warms the cache, `BaseReader` exposes
// the value plus a subscription. There is no global store — the element patches
// its own DOM on the core update lifecycle.

import { BaseElement, BaseLoader, BaseReader } from "@kerpa/core";

import type { Config } from "../../shared/types.ts";
import { ConfigQuery } from "./queries/config.ts";
import { PingQuery } from "./queries/ping.ts";
import { KerpaExtensionsTemplate } from "./templates/kerpa-extensions.template.ts";
import type {
  KerpaExtensionsData,
  KerpaExtensionsRefs,
} from "./templates/kerpa-extensions.template.html";

type Tone = "pending" | "ok" | "bad";

const TONE_CLASSES = ["text-amber-700", "text-emerald-700", "text-red-700"];
const TONE_CLASS: Record<Tone, string> = {
  pending: "text-amber-700",
  ok: "text-emerald-700",
  bad: "text-red-700",
};

export class KerpaExtensions extends BaseElement<KerpaExtensionsData, KerpaExtensionsRefs> {
  static tag = "kerpa-extensions";
  static template = new KerpaExtensionsTemplate();

  readonly #configQuery = new ConfigQuery();
  readonly #config = new BaseReader<Config>(this.#configQuery);
  readonly #configLoader = new BaseLoader<Config>(this.#configQuery);

  readonly #pingQuery = new PingQuery();
  readonly #ping = new BaseReader<string>(this.#pingQuery);
  readonly #pingLoader = new BaseLoader<string>(this.#pingQuery);

  build(): void {
    this.effect(() => {
      const stop = [
        this.#config.subscribe(() => this.requestUpdate()),
        this.#ping.subscribe(() => this.requestUpdate()),
      ];
      return () => {
        for (const off of stop) off();
      };
    });

    void this.#configLoader.load().catch(() => {});
    void this.#pingLoader.load().catch(() => {});
  }

  update(): void {
    const config = this.#config.data;
    const ping = this.#ping.data;

    const shellTone: Tone = config
      ? "ok"
      : this.#configLoader.status === "error"
        ? "bad"
        : "pending";
    const apiTone: Tone = ping ? "ok" : this.#pingLoader.status === "error" ? "bad" : "pending";

    this.patch({
      shell: config ? "ready" : shellTone === "bad" ? "config unavailable" : "loading",
      backend: config?.backendUrl ?? "unknown",
      api: ping ?? (apiTone === "bad" ? "unavailable" : "connecting"),
    });

    applyTone(this.refs.shell, shellTone);
    applyTone(this.refs.api, apiTone);
  }
}

function applyTone(node: HTMLElement, tone: Tone): void {
  node.classList.remove(...TONE_CLASSES);
  node.classList.add(TONE_CLASS[tone]);
}
