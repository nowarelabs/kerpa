import { BaseTemplate } from "@kerpa/core";

import analyticsTpl, { type KerpaAnalyticsData } from "./kerpa-analytics.template.html";

/** The shell needs no patch override: `data-slot` writes every field. */
export class KerpaAnalyticsTemplate extends BaseTemplate<KerpaAnalyticsData> {
  constructor(template: HTMLTemplateElement = analyticsTpl) {
    super(template);
  }
}
