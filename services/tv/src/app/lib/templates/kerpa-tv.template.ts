import { BaseTemplate } from "@kerpa/core";

import tvTpl, { type KerpaTvData } from "./kerpa-tv.template.html";

/** The shell needs no patch override: `data-slot` writes every field. */
export class KerpaTvTemplate extends BaseTemplate<KerpaTvData> {
  constructor(template: HTMLTemplateElement = tvTpl) {
    super(template);
  }
}
