import { BaseTemplate } from "@kerpa/core";

import adminTpl, { type KerpaAdminData } from "./kerpa-admin.template.html";

/** The shell needs no patch override: `data-slot` writes every field. */
export class KerpaAdminTemplate extends BaseTemplate<KerpaAdminData> {
  constructor(template: HTMLTemplateElement = adminTpl) {
    super(template);
  }
}
