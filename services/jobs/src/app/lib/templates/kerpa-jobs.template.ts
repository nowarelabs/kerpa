import { BaseTemplate } from "@kerpa/core";

import jobsTpl, { type KerpaJobsData } from "./kerpa-jobs.template.html";

/** The shell needs no patch override: `data-slot` writes every field. */
export class KerpaJobsTemplate extends BaseTemplate<KerpaJobsData> {
  constructor(template: HTMLTemplateElement = jobsTpl) {
    super(template);
  }
}
