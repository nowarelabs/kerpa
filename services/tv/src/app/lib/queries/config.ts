import { BaseQuery, type QueryOptions } from "@kerpa/core";

import type { Config } from "../../../shared/types.ts";

/** Reads the shell's runtime configuration from `/config.json`. */
export class ConfigQuery extends BaseQuery<Config> {
  constructor(options: QueryOptions<Config> = {}) {
    super({ key: "config", ...options });
  }

  protected async fetch(signal: AbortSignal): Promise<Config> {
    const response = await fetch("/config.json", { signal });
    if (!response.ok) throw new Error(`config ${response.status}`);
    return (await response.json()) as Config;
  }
}
