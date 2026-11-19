import { beforeEach, describe, expect, test } from "vite-plus/test";

import { BaseController, BaseElement } from "../src/index.js";

class ProbeController extends BaseController {
  readonly log: string[];

  constructor(log: string[]) {
    super();
    this.log = log;
  }

  protected override onAttach(): void {
    this.log.push("controller attach");
    this.effect(() => {
      this.log.push("inner-1 attach");
      return () => this.log.push("inner-1 detach");
    });
    this.effect(() => {
      this.log.push("inner-2 attach");
      return () => this.log.push("inner-2 detach");
    });
  }

  protected override onDetach(): void {
    this.log.push("controller detach");
  }
}

class ProbeElement extends BaseElement {
  static tag = "t-probe";

  log: string[] = [];

  build(): void {
    // Attached first -> torn down last.
    this.effect(() => {
      this.log.push("outer attach");
      return () => this.log.push("outer detach");
    });

    this.use(new ProbeController(this.log));

    this.effect(() => {
      this.log.push("late attach");
      return () => this.log.push("late detach");
    });
  }
}

BaseElement.define(ProbeElement);

describe("effects and controllers", () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  test("attaches in registration order and tears down LIFO", () => {
    const element = document.createElement("t-probe") as ProbeElement;

    document.body.append(element);

    expect(element.log).toEqual([
      "outer attach",
      "controller attach",
      "inner-1 attach",
      "inner-2 attach",
      "late attach",
    ]);

    element.remove();

    expect(element.log).toEqual([
      "outer attach",
      "controller attach",
      "inner-1 attach",
      "inner-2 attach",
      "late attach",
      "late detach",
      "inner-2 detach",
      "inner-1 detach",
      "controller detach",
      "outer detach",
    ]);
  });

  test("re-mount is idempotent and re-attaches in the original order", () => {
    const element = document.createElement("t-probe") as ProbeElement;

    document.body.append(element);
    element.remove();
    element.log.length = 0;

    document.body.append(element);

    expect(element.log).toEqual([
      "outer attach",
      "controller attach",
      "inner-1 attach",
      "inner-2 attach",
      "late attach",
    ]);

    element.remove();
    element.log.length = 0;

    document.body.append(element);
    element.remove();
    element.log.length = 0;

    document.body.append(element);
    element.remove();

    expect(element.log.filter((entry) => entry.endsWith("detach"))).toEqual([
      "late detach",
      "inner-2 detach",
      "inner-1 detach",
      "controller detach",
      "outer detach",
    ]);
  });

  test("a controller can read its host while attached", () => {
    const log: string[] = [];

    class ReadingController extends BaseController<HTMLElement> {
      protected override onAttach(host: HTMLElement): void {
        log.push(host.tagName.toLowerCase());
      }
    }

    const element = document.createElement("t-probe") as ProbeElement;
    const controller = new ReadingController();

    document.body.append(element);
    element.use(controller);

    expect(log).toEqual(["t-probe"]);
    expect(controller.attached).toBe(true);

    element.remove();
    expect(controller.attached).toBe(false);
  });
});
