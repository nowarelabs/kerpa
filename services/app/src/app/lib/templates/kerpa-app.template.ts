import { BaseTemplate } from "@kerpa/core";

import appTpl, { type KerpaAppData } from "./kerpa-app.template.html";

/** The shell needs no patch override: `data-slot` writes every field. */
export class KerpaAppTemplate extends BaseTemplate<KerpaAppData> {
  constructor(template: HTMLTemplateElement = appTpl) {
    super(template);
  }
}
