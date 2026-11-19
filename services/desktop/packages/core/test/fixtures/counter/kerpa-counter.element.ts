import { BaseElement, BaseUiEvent } from "@kerpa/core";

import { KerpaCounterTemplate } from "./kerpa-counter.template.js";
import type { KerpaCounterData, KerpaCounterRefs } from "./kerpa-counter.template.html";

export class CounterIncrement extends BaseUiEvent<{ step: number }> {
  static readonly eventName = "kerpa:counter-increment";
}

export class KerpaCounter extends BaseElement<KerpaCounterData, KerpaCounterRefs> {
  static tag = "kerpa-counter";
  static template = new KerpaCounterTemplate();
  static emits = [CounterIncrement] as const;

  static attrs = {
    count: { type: Number, reflect: true },
    step: { type: Number },
  } as const;

  // Dynamic accessors come from `static attrs`; declare them for the instance
  // type so `this.count` is a number rather than an `any` lookup.
  declare count: number;
  declare step: number;

  build(): void {
    this.refs.inc.setAttribute("aria-label", "Increment counter");
  }

  onIncClick(): void {
    const step = this.step || 1;
    this.count = (this.count || 0) + step;
    this.emit(new CounterIncrement({ step }));
  }

  update(): void {
    this.patch({ label: `Count: ${this.count ?? 0}` });
  }
}

BaseElement.define(KerpaCounter);
