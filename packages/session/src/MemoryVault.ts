/** An in-memory session vault, for tests and non-browser hosts. */
export class MemoryVault {
  #token: string | null = null;

  async read(): Promise<string | null> {
    return this.#token;
  }

  async write(token: string): Promise<void> {
    this.#token = token;
  }

  async clear(): Promise<void> {
    this.#token = null;
  }
}
