import { BaseTemplate } from "@kerpa/core";

import desktopTpl, { type KerpaDesktopData } from "./kerpa-desktop.template.html";

/** The shell needs no patch override: `data-slot` writes every field. */
export class KerpaDesktopTemplate extends BaseTemplate<KerpaDesktopData> {
  constructor(template: HTMLTemplateElement = desktopTpl) {
    super(template);
  }
}
