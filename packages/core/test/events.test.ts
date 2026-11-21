import { describe, expect, test } from "vite-plus/test";

import {
  BaseElement,
  BaseEvent,
  BaseTemplate,
  BaseUiEvent,
  validateEmits,
  type EventConstructor,
} from "../src/index.js";

class Ping extends BaseUiEvent<{ n: number }> {
  static readonly eventName = "test:ping";
}

class Quiet extends BaseEvent<{ ok: boolean }> {
  static readonly eventName = "test:quiet";
}

class Unnamed extends BaseEvent<void> {}

function template(): HTMLTemplateElement {
  const element = document.createElement("template");
  element.id = "t-events";
  element.innerHTML = `<button data-ref="go">Go</button>`;
  return element;
}

function defineEventsElement(): void {
  if (customElements.get("t-events")) return;

  class EventsElement extends BaseElement<unknown, { go: HTMLButtonElement }> {
    static tag = "t-events";
    static template = new BaseTemplate<unknown>(template());
    static emits = [Ping] as const;
    static on = {
      "test:quiet": "handlePing",
      "keydown:Escape": "handleEscape",
    } as const;

    received: string[] = [];

    onGoClick(): void {
      this.emit(new Ping({ n: 1 }));
    }

    handlePing(): void {
      this.received.push("ping");
    }

    handleEscape(): void {
      this.received.push("escape");
    }
  }

  customElements.define("t-events", EventsElement);
}

describe("events", () => {
  test("BaseUiEvent carries detail, bubbles and uses its static name", () => {
    const event = new Ping({ n: 3 });

    expect(event.type).toBe("test:ping");
    expect(event.detail).toEqual({ n: 3 });
    expect(event.bubbles).toBe(true);
    expect(event instanceof BaseEvent).toBe(true);
  });

  test("BaseEvent stays local and validates its name", () => {
    const event = new Quiet({ ok: true });

    expect(event.type).toBe("test:quiet");
    expect(event.bubbles).toBe(false);
    expect(() => new Unnamed()).toThrow(/static eventName/);
  });

  test("validateEmits rejects missing names, duplicates and non-events", () => {
    expect(() => validateEmits("x", [Ping, Ping])).toThrow(/duplicate event/);
    expect(() => validateEmits("x", [Unnamed])).toThrow(/static eventName/);
    expect(() => validateEmits("x", [class Nope {} as unknown as EventConstructor])).toThrow(
      /must extend BaseEvent/,
    );
  });

  test("emit dispatches a declared event and rejects an undeclared one", () => {
    defineEventsElement();

    const element = document.createElement("t-events") as HTMLElement & {
      emit(event: BaseEvent<unknown>): void;
    };
    document.body.append(element);

    let seen = 0;
    element.addEventListener(Ping.eventName, () => (seen += 1));
    element.emit(new Ping({ n: 1 }));

    expect(seen).toBe(1);
    expect(() => element.emit(new Quiet({ ok: true }))).toThrow(/\[1009\]/);

    element.remove();
  });

  test("on<Ref><Event> wires refs, and static on handles custom events and keys", () => {
    defineEventsElement();

    const element = document.createElement("t-events") as HTMLElement & {
      received: string[];
      emit(event: BaseEvent<unknown>): void;
    };
    document.body.append(element);

    const emitted: Ping[] = [];
    element.addEventListener(Ping.eventName, (event) => emitted.push(event as Ping));

    (element as unknown as { refs: { go: HTMLButtonElement } }).refs.go.dispatchEvent(
      new Event("click"),
    );

    element.dispatchEvent(new Quiet({ ok: true }));

    const key = new Event("keydown");
    Object.assign(key, { key: "Escape" });
    element.dispatchEvent(key);

    expect(emitted).toHaveLength(1);
    expect(element.received).toEqual(["ping", "escape"]);

    // Convention listeners are removed on disconnect.
    element.remove();
    (element as unknown as { refs: { go: HTMLButtonElement } }).refs.go.dispatchEvent(
      new Event("click"),
    );

    expect(emitted).toHaveLength(1);
  });
});
