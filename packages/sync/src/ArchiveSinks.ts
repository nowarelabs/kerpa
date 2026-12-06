// Archive sinks for the outbox retention sweep.
//
// `OutboxArchiver` only needs `put(key, body)`. These implementations cover a
// local prototype, an R2/S3-compatible HTTP endpoint, and the filesystem. A
// project with a different object store supplies its own `ArchiveSink`.

import type { ArchiveSink } from "./types.js";

/** Keeps every archived object in memory. Useful in tests and local demos. */
export class MemoryArchiveSink implements ArchiveSink {
  readonly objects = new Map<string, string>();

  async put(key: string, body: string): Promise<{ etag: string; size: number }> {
    this.objects.set(key, body);
    return { etag: etag(body), size: byteLength(body) };
  }

  get(key: string): string | undefined {
    return this.objects.get(key);
  }

  clear(): void {
    this.objects.clear();
  }
}

export interface FetchArchiveSinkOptions {
  /** Base URL of the bucket, without a trailing slash. */
  baseUrl: string;
  /** Extra headers, for example an authorization header. */
  headers?: Record<string, string>;
  /**
   * Add authentication or rewrite the request. Receives the key and body and
   * returns the headers for the PUT.
   */
  sign?: (key: string, body: string) => Record<string, string> | Promise<Record<string, string>>;
  fetch?: typeof fetch;
}

/**
 * PUTs archived objects to an R2/S3-compatible HTTP endpoint.
 *
 * Signing is deliberately pluggable: S3 SigV4 needs a secret and a clock, and
 * an R2 binding can be used directly instead. This class owns the HTTP shape,
 * not the credential policy.
 */
export class FetchArchiveSink implements ArchiveSink {
  readonly #options: FetchArchiveSinkOptions;

  constructor(options: FetchArchiveSinkOptions) {
    this.#options = options;
  }

  async put(key: string, body: string): Promise<{ etag: string; size: number }> {
    const url = `${this.#options.baseUrl.replace(/\/+$/, "")}/${key.replace(/^\/+/, "")}`;
    const signed = (await this.#options.sign?.(key, body)) ?? {};
    const response = await (this.#options.fetch ?? fetch)(url, {
      method: "PUT",
      headers: { "content-type": "application/json", ...this.#options.headers, ...signed },
      body,
    });

    if (!response.ok) {
      throw new Error(`Archive PUT ${url} failed with ${response.status}.`);
    }

    return {
      etag: response.headers.get("etag")?.replaceAll('"', "") ?? etag(body),
      size: byteLength(body),
    };
  }
}

/** A stable-enough content tag for stores that do not return one. */
export function etag(body: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < body.length; index += 1) {
    hash ^= body.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function byteLength(body: string): number {
  return new TextEncoder().encode(body).byteLength;
}
