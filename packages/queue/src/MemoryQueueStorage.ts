/** An in-memory queue sink, for tests and non-browser hosts. */
export class MemoryQueueStorage {
  #value: string | null = null;

  async read(): Promise<string | null> {
    return this.#value;
  }

  async write(value: string): Promise<void> {
    this.#value = value;
  }

  async remove(): Promise<void> {
    this.#value = null;
  }
}
