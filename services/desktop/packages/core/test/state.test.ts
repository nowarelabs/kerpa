import { describe, expect, test } from "vite-plus/test";

import {
  BaseAction,
  BaseCommand,
  BaseLoader,
  BasePage,
  BaseQuery,
  BaseReader,
  BaseSelector,
  BaseSetting,
  BaseTransport,
  BaseWriter,
  BaseElement,
  type CommandContext,
  type StorageLike,
} from "../src/index.js";

class TestQuery extends BaseQuery<number> {
  calls = 0;
  fail = false;

  protected override async fetch(): Promise<number> {
    this.calls += 1;
    if (this.fail) throw new Error("boom");
    return this.calls;
  }
}

class Doubled extends BaseSelector<number, number> {
  protected override select(value: number): number {
    return value * 2;
  }
}

describe("queries and capability handles", () => {
  test("deduplicates concurrent ensures and respects staleTime", async () => {
    const query = new TestQuery({ staleTime: 10_000 });

    const first = query.ensure();
    const second = query.ensure();

    expect(first).toBe(second);
    await expect(first).resolves.toBe(1);
    expect(query.calls).toBe(1);

    await expect(query.ensure()).resolves.toBe(1);
    expect(query.calls).toBe(1);

    await expect(query.refresh()).resolves.toBe(2);
    expect(query.calls).toBe(2);
  });

  test("tracks status, errors and cache writes", async () => {
    const query = new TestQuery();
    const seen: string[] = [];
    const off = query.subscribe(() => seen.push(query.status));

    query.setData(7);
    expect(query.data).toBe(7);
    expect(query.status).toBe("success");

    query.fail = true;
    await expect(query.refresh()).rejects.toThrow("boom");
    expect(query.status).toBe("error");
    expect(query.error).toBeInstanceOf(Error);

    query.setData(8);
    expect(query.data).toBe(8);
    expect(seen.length).toBeGreaterThanOrEqual(3);

    off();
  });

  test("a selector projects and memoizes over a readable source", () => {
    const query = new TestQuery();
    const selector = new Doubled(query);

    expect(selector.data).toBeUndefined();

    query.setData(2);
    expect(selector.data).toBe(4);

    let updates = 0;
    const off = selector.subscribe(() => (updates += 1));

    query.setData(3);
    expect(selector.data).toBe(6);
    expect(updates).toBe(1);

    query.setData(3);
    expect(updates).toBe(1);

    off();
    query.setData(4);
    expect(updates).toBe(1);
  });

  test("reader, loader and writer expose their narrow capabilities", async () => {
    const query = new TestQuery();
    const reader = new BaseReader(query);
    const loader = new BaseLoader(query);
    const writer = new BaseWriter(query);

    expect(() => reader.value).toThrow(/no data/);
    expect(loader.status).toBe("idle");

    await loader.load();
    expect(reader.value).toBe(1);
    expect(loader.status).toBe("success");

    writer.write(10);
    expect(reader.data).toBe(10);

    writer.update((current) => (current ?? 0) + 1);
    expect(reader.data).toBe(11);
  });

  test("setting validates, persists and resets", () => {
    const store = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => void store.set(key, value),
      removeItem: (key) => void store.delete(key),
    };

    const setting = new BaseSetting<number>({
      key: "count",
      defaultValue: 1,
      storage,
      validate: (value) => typeof value === "number" && value >= 0,
    });

    expect(setting.value).toBe(1);

    setting.value = 4;
    expect(store.get("count")).toBe("4");

    const reloaded = new BaseSetting<number>({
      key: "count",
      defaultValue: 1,
      storage,
      validate: (value) => typeof value === "number" && value >= 0,
    });
    expect(reloaded.value).toBe(4);

    expect(() => {
      setting.value = -1;
    }).toThrow(/rejected/);

    let notified = 0;
    setting.subscribe(() => (notified += 1));
    setting.reset();
    expect(setting.value).toBe(1);
    expect(notified).toBe(1);
    expect(store.has("count")).toBe(false);
  });

  test("an action is a one-shot handler", async () => {
    class Add extends BaseAction<number, number> {
      execute(): number {
        return this.payload + 1;
      }
    }

    await expect(new Add(1).run()).resolves.toBe(2);
  });
});

class DropCommand extends BaseCommand<number, number> {
  static override concurrency = "drop" as const;
  static calls = 0;

  async execute(payload: number): Promise<number> {
    DropCommand.calls += 1;
    await Promise.resolve();
    return payload;
  }
}

class ReplaceCommand extends BaseCommand<number, number> {
  static override concurrency = "replace" as const;

  execute(payload: number, context: CommandContext): Promise<number> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(payload), 5);
      context.signal.addEventListener("abort", () => {
        clearTimeout(timer);
        const error = new Error("aborted");
        error.name = "AbortError";
        reject(error);
      });
    });
  }
}

class QueueCommand extends BaseCommand<number, number> {
  static override concurrency = "queue" as const;
  static order: number[] = [];

  async execute(payload: number): Promise<number> {
    QueueCommand.order.push(payload);
    await new Promise((resolve) => setTimeout(resolve, 1));
    return payload;
  }
}

class OkCommand extends BaseCommand<{ n: number }, number> {
  async execute(payload: { n: number }): Promise<number> {
    return payload.n + 1;
  }
}

class FailCommand extends BaseCommand<void, void> {
  async execute(): Promise<void> {
    throw new Error("no");
  }
}

class TestPage extends BasePage {
  static tag = "t-page";
  transport = new BaseTransport();
  log: string[] = [];

  onOkSuccess(result: number, payload: { n: number }): void {
    this.log.push(`ok:${result}:${payload.n}`);
  }

  onFailError(error: unknown): void {
    this.log.push(`error:${(error as Error).message}`);
  }

  run<TPayload, TResult>(
    command: typeof OkCommand | typeof FailCommand,
    payload: TPayload,
  ): Promise<TResult> {
    return this.do(command as never, payload) as Promise<TResult>;
  }
}

BaseElement.define(TestPage);

describe("commands and transport", () => {
  test("drop joins the in-flight invocation", async () => {
    DropCommand.calls = 0;
    const transport = new BaseTransport();

    const first = transport.do(DropCommand, 1);
    const second = transport.do(DropCommand, 2);

    expect(second).toBe(first);
    await expect(first).resolves.toBe(1);
    expect(DropCommand.calls).toBe(1);
  });

  test("replace aborts the previous invocation", async () => {
    const transport = new BaseTransport();

    const first = transport.do(ReplaceCommand, 1);
    const second = transport.do(ReplaceCommand, 2);

    await expect(first).rejects.toThrow("aborted");
    await expect(second).resolves.toBe(2);
  });

  test("queue runs commands in order", async () => {
    QueueCommand.order = [];
    const transport = new BaseTransport();

    const first = transport.do(QueueCommand, 1);
    const second = transport.do(QueueCommand, 2);

    await expect(Promise.all([first, second])).resolves.toEqual([1, 2]);
    expect(QueueCommand.order).toEqual([1, 2]);
  });

  test("a page invokes commands and calls its result hooks", async () => {
    const page = document.createElement("t-page") as TestPage;

    await expect(page.run(OkCommand, { n: 1 })).resolves.toBe(2);
    await expect(page.run(FailCommand, undefined)).rejects.toThrow("no");

    expect(page.log).toEqual(["ok:2:1", "error:no"]);
  });
});
