import { BaseTemplate } from "@kerpa/core";

import infraTpl, { type KerpaInfraData } from "./kerpa-infra.template.html";

/** The shell needs no patch override: `data-slot` writes every field. */
export class KerpaInfraTemplate extends BaseTemplate<KerpaInfraData> {
  constructor(template: HTMLTemplateElement = infraTpl) {
    super(template);
  }
}
