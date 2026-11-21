import { BaseTemplate } from "@kerpa/core";

import aiTpl, { type KerpaAiData } from "./kerpa-ai.template.html";

/** The shell needs no patch override: `data-slot` writes every field. */
export class KerpaAiTemplate extends BaseTemplate<KerpaAiData> {
  constructor(template: HTMLTemplateElement = aiTpl) {
    super(template);
  }
}
