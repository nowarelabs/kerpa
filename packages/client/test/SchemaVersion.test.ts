import { describe, expect, it } from "vite-plus/test";

import { ClientSchema, type VersionStorage } from "../src/SchemaVersion.js";

function recorder(): VersionStorage & { seen: string[] } {
  const map = new Map<string, string>();
  const seen: string[] = [];
  return {
    seen,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      seen.push(`${key}=${value}`);
      map.set(key, value);
    },
  };
}

describe("ClientSchema", () => {
  it("starts at the declared version and reports staleness by equality", () => {
    const client = new ClientSchema({ version: 5, storage: recorder() });

    expect(client.version).toBe(5);
    expect(client.isStale(5)).toBe(false);
    expect(client.isStale(6)).toBe(true);
  });

  it("resumes from the version a previous client recorded", async () => {
    const storage = recorder();
    await new ClientSchema({ version: 1, storage }).migrate(5);

    const resumed = new ClientSchema({ version: 1, storage });
    expect(resumed.version).toBe(5);
    expect(resumed.isStale(5)).toBe(false);
  });
});

describe("ClientSchema.migrate", () => {
  it("runs only the upgrades up to the server version, in ascending order", async () => {
    const ran: number[] = [];
    const storage = recorder();
    const client = new ClientSchema({
      version: 1,
      storage,
      upgrades: [
        { version: 3, run: () => void ran.push(3) },
        { version: 2, run: () => void ran.push(2) },
        { version: 4, run: () => void ran.push(4) },
      ],
    });

    const result = await client.migrate(3);

    expect(ran).toEqual([2, 3]);
    expect(result).toEqual({ from: 1, to: 3, applied: [2, 3] });
    expect(client.version).toBe(3);
    expect(storage.seen).toContain("kerpa:schema-version=3");
  });

  it("awaits an asynchronous upgrade", async () => {
    let done = false;
    const client = new ClientSchema({
      version: 1,
      upgrades: [
        {
          version: 2,
          run: async () => {
            await Promise.resolve();
            done = true;
          },
        },
      ],
    });

    await client.migrate(2);

    expect(done).toBe(true);
  });

  it("records the server version even when it moves backwards", async () => {
    const client = new ClientSchema({ version: 5, storage: recorder() });

    const result = await client.migrate(3);

    expect(result).toEqual({ from: 5, to: 3, applied: [] });
    expect(client.version).toBe(3);
  });

  it("honours a custom storage key", async () => {
    const storage = recorder();
    await new ClientSchema({ version: 2, storage, storageKey: "app:schema" }).migrate(3);

    expect(storage.seen).toEqual(["app:schema=3"]);
  });

  it("keeps its own version when no storage is given", async () => {
    await new ClientSchema({ version: 1, upgrades: [{ version: 2, run: () => {} }] }).migrate(2);

    expect(new ClientSchema({ version: 1 }).version).toBe(1);
  });
});
