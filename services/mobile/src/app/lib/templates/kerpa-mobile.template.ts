import { BaseTemplate } from "@kerpa/core";

import mobileTpl, { type KerpaMobileData } from "./kerpa-mobile.template.html";

/** The shell needs no patch override: `data-slot` writes every field. */
export class KerpaMobileTemplate extends BaseTemplate<KerpaMobileData> {
  constructor(template: HTMLTemplateElement = mobileTpl) {
    super(template);
  }
}
