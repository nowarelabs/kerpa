import { BaseTemplate } from "@kerpa/core";

import dbTpl, { type KerpaDbData } from "./kerpa-db.template.html";

/** The shell needs no patch override: `data-slot` writes every field. */
export class KerpaDbTemplate extends BaseTemplate<KerpaDbData> {
  constructor(template: HTMLTemplateElement = dbTpl) {
    super(template);
  }
}
