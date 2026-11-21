import { BaseTemplate } from "@kerpa/core";

import watchTpl, { type KerpaWatchData } from "./kerpa-watch.template.html";

/** The shell needs no patch override: `data-slot` writes every field. */
export class KerpaWatchTemplate extends BaseTemplate<KerpaWatchData> {
  constructor(template: HTMLTemplateElement = watchTpl) {
    super(template);
  }
}
