import { BaseTemplate } from "@kerpa/core";

import iotTpl, { type KerpaIotData } from "./kerpa-iot.template.html";

/** The shell needs no patch override: `data-slot` writes every field. */
export class KerpaIotTemplate extends BaseTemplate<KerpaIotData> {
  constructor(template: HTMLTemplateElement = iotTpl) {
    super(template);
  }
}
