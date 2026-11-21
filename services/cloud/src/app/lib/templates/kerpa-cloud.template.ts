import { BaseTemplate } from "@kerpa/core";

import cloudTpl, { type KerpaCloudData } from "./kerpa-cloud.template.html";

/** The shell needs no patch override: `data-slot` writes every field. */
export class KerpaCloudTemplate extends BaseTemplate<KerpaCloudData> {
  constructor(template: HTMLTemplateElement = cloudTpl) {
    super(template);
  }
}
