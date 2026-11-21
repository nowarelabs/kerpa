import { BaseTemplate } from "@kerpa/core";

import webTpl, { type KerpaWebData } from "./kerpa-web.template.html";

/** The shell needs no patch override: `data-slot` writes every field. */
export class KerpaWebTemplate extends BaseTemplate<KerpaWebData> {
  constructor(template: HTMLTemplateElement = webTpl) {
    super(template);
  }
}
