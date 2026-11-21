import { BaseTemplate } from "@kerpa/core";

import cliTpl, { type KerpaCliData } from "./kerpa-cli.template.html";

/** The shell needs no patch override: `data-slot` writes every field. */
export class KerpaCliTemplate extends BaseTemplate<KerpaCliData> {
  constructor(template: HTMLTemplateElement = cliTpl) {
    super(template);
  }
}
