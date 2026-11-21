import { BaseTemplate } from "@kerpa/core";

import docsTpl, { type KerpaDocsData } from "./kerpa-docs.template.html";

/** The shell needs no patch override: `data-slot` writes every field. */
export class KerpaDocsTemplate extends BaseTemplate<KerpaDocsData> {
  constructor(template: HTMLTemplateElement = docsTpl) {
    super(template);
  }
}
