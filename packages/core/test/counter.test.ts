import { beforeEach, describe, expect, test } from "vite-plus/test";

import { CounterIncrement, KerpaCounter } from "./fixtures/counter/kerpa-counter.element.js";

describe("kerpa-counter walkthrough", () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  test("stamps the generated template, caches typed refs and patches a slot", async () => {
    const element = document.createElement("kerpa-counter") as KerpaCounter;

    element.setAttribute("count", "0");
    element.setAttribute("step", "2");
    document.body.append(element);

    await element.updateComplete;

    expect(element.refs.label.textContent).toBe("Count: 0");
    expect(element.refs.inc.getAttribute("aria-label")).toBe("Increment counter");
    expect(element.refs.inc).toBeInstanceOf(HTMLButtonElement);
  });

  test("convention wiring, reflection and typed emission work together", async () => {
    const element = document.createElement("kerpa-counter") as KerpaCounter;
    const events: CounterIncrement[] = [];

    element.setAttribute("step", "3");
    element.addEventListener(CounterIncrement.eventName, (event) =>
      events.push(event as CounterIncrement),
    );
    document.body.append(element);

    await element.updateComplete;
    element.refs.inc.dispatchEvent(new Event("click"));
    await element.updateComplete;

    expect(element.count).toBe(3);
    expect(element.getAttribute("count")).toBe("3");
    expect(element.refs.label.textContent).toBe("Count: 3");
    expect(events).toHaveLength(1);
    expect(events[0]!.detail).toEqual({ step: 3 });
  });

  test("an undeclared event fails loudly", () => {
    const element = document.createElement("kerpa-counter") as KerpaCounter;

    // Quiet is not in the counter's static emits list.
    class Quiet extends CounterIncrement {}
    Object.defineProperty(Quiet, "eventName", { value: "kerpa:quiet" });

    expect(() => element.emit(new Quiet({ step: 1 }))).toThrow(/\[1009\]/);
  });
});
