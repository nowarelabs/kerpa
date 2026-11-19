import { BaseTemplate } from "@kerpa/core";

import counterTpl, { type KerpaCounterData } from "./kerpa-counter.template.html";

/** The counter template needs no override: `data-bind="label"` writes the slot. */
export class KerpaCounterTemplate extends BaseTemplate<KerpaCounterData> {
  constructor(template: HTMLTemplateElement = counterTpl) {
    super(template);
  }
}
