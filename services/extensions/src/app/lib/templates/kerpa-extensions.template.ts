import { BaseTemplate } from "@kerpa/core";

import extensionsTpl, { type KerpaExtensionsData } from "./kerpa-extensions.template.html";

/** The shell needs no patch override: `data-slot` writes every field. */
export class KerpaExtensionsTemplate extends BaseTemplate<KerpaExtensionsData> {
  constructor(template: HTMLTemplateElement = extensionsTpl) {
    super(template);
  }
}
