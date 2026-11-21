import { BaseTemplate } from "@kerpa/core";

import backendTpl, { type KerpaBackendData } from "./kerpa-backend.template.html";

/** The shell needs no patch override: `data-slot` writes every field. */
export class KerpaBackendTemplate extends BaseTemplate<KerpaBackendData> {
  constructor(template: HTMLTemplateElement = backendTpl) {
    super(template);
  }
}
