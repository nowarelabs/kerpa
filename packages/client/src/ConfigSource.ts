// Backend discovery.
//
// The shell serves `/config.json` next to the bundle, so the browser learns the
// backend URL at runtime rather than at build time. One fetch is cached for the
// life of the page; a missing or malformed file resolves to `null` so callers
// can report "backend unavailable" without a stack trace.

export interface AppConfig {
  /** Base URL of the RPC backend. */
  readonly backendUrl?: string;
}

export class ConfigSource {
  readonly url: string;

  #cached?: Promise<AppConfig | null>;

  constructor(url = "/config.json") {
    this.url = url;
  }

  load(): Promise<AppConfig | null> {
    this.#cached ??= this.#fetch();
    return this.#cached;
  }

  /** Drop the cache; the next `load()` fetches again. */
  clear(): void {
    this.#cached = undefined;
  }

  async #fetch(): Promise<AppConfig | null> {
    try {
      const response = await fetch(this.url, { cache: "no-store" });
      if (!response.ok) return null;
      return (await response.json()) as AppConfig;
    } catch {
      return null;
    }
  }
}
