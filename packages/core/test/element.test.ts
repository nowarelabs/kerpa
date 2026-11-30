import { beforeEach, describe, expect, test } from "vite-plus/test";

import { BaseElement, BaseSection, BaseTemplate } from "../src/index.js";

function template(id: string, markup: string): HTMLTemplateElement {
  const element = document.createElement("template");
  element.id = id;
  element.innerHTML = markup;
  return element;
}

class AttrElement extends BaseElement<{ label: string }, { button: HTMLButtonElement }> {
  static tag = "t-attrs";
  static template = new BaseTemplate<{ label: string }>(
    template("t-attrs", `<span data-slot="label"></span><button data-ref="button"></button>`),
  );
  static attrs = {
    count: { type: Number, reflect: true },
    step: { type: Number },
  } as const;
  static props = {
    qty: { default: 0 },
  } as const;

  declare count: number;
  declare step: number;
  declare qty: number;

  built = 0;
  updates = 0;
  afterUpdates = 0;
  will: number[] = [];

  build(): void {
    this.built += 1;
    this.refs.button.setAttribute("data-built", "yes");
  }

  willUpdate(): void {
    this.will.push(this.count);
    if (this.count > 10) this.count = 10;
  }

  update(): void {
    this.updates += 1;
    this.patch({ label: `count=${this.count}` });
  }

  updated(): void {
    this.afterUpdates += 1;
  }
}

class DataElement extends BaseElement<{ id: string }, { value: HTMLSpanElement }> {
  static tag = "t-data";
  static template = new BaseTemplate<{ id: string }>(
    template("t-data", `<span data-ref="value" data-slot="id"></span>`),
  );

  updates = 0;

  update(changed: ReadonlySet<string>): void {
    this.updates += 1;
    super.update(changed);
  }
}

class GuardElement extends BaseElement {
  static tag = "t-guard";

  log: string[] = [];

  capture(): (value: string) => void {
    return this.guard((value: string) => this.log.push(value));
  }
}

class ChildElement extends BaseElement {
  static tag = "t-child-element";
  static template = new BaseTemplate(template("t-child-element", `<i>child</i>`));
}

class ParentElement extends BaseElement<unknown, { child: HTMLElement }> {
  static tag = "t-parent-element";
  static template = new BaseTemplate(
    template("t-parent-element", `<t-child-element data-ref="child"></t-child-element>`),
  );

  child(): ChildElement {
    return this.refAs(ChildElement, "child");
  }

  wrong(): Element {
    return this.refAs(ParentElement, "child");
  }
}

class AdoptElement extends BaseSection {
  static tag = "t-adopt";
  static template = new BaseTemplate(
    template(
      "t-adopt",
      `<header data-slot-target="header"></header><main data-slot-target="body"></main>`,
    ),
  );

  build(): void {
    this.adopt();
  }

  project(nodes: Node | readonly Node[] | null): void {
    this.projectSlot("body", nodes);
  }
}

class NestedRefChild extends BaseElement {
  static tag = "t-nested-ref-child";
  static template = new BaseTemplate(template("t-nested-ref-child", `<i data-ref="panel"></i>`));
}

class NestedRefParent extends BaseElement<unknown, { panel: HTMLElement }> {
  static tag = "t-nested-ref-parent";
  static template = new BaseTemplate(
    template("t-nested-ref-parent", `<t-nested-ref-child data-ref="panel"></t-nested-ref-child>`),
  );
}

for (const element of [
  AttrElement,
  DataElement,
  GuardElement,
  ChildElement,
  ParentElement,
  AdoptElement,
  NestedRefChild,
  NestedRefParent,
]) {
  BaseElement.define(element);
}

describe("BaseElement", () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  test("stamps once, runs build once and resolves refs", async () => {
    const element = document.createElement("t-attrs") as AttrElement;
    element.setAttribute("count", "3");
    element.setAttribute("step", "2");

    document.body.append(element);
    await element.updateComplete;

    expect(element.built).toBe(1);
    expect(element.refs.button.getAttribute("data-built")).toBe("yes");
    expect(element.count).toBe(3);
    expect(element.step).toBe(2);
    expect(element.qty).toBe(0);
    expect(element.querySelector('[data-slot="label"]')?.textContent).toBe("count=3");

    document.body.append(document.createElement("span"));
    element.remove();
    document.body.append(element);
    await element.updateComplete;

    expect(element.built).toBe(1);
  });

  test("keeps the host ref over a same-named ref inside a nested component", async () => {
    const element = document.createElement("t-nested-ref-parent") as NestedRefParent;
    document.body.append(element);
    await element.updateComplete;

    expect(element.refs.panel.tagName.toLowerCase()).toBe("t-nested-ref-child");
  });

  test("parses, reflects and batches attribute/property updates", async () => {
    const element = document.createElement("t-attrs") as AttrElement;
    document.body.append(element);
    await element.updateComplete;

    const before = element.updates;

    element.count = 1;
    element.count = 2;
    element.step = 4;
    element.qty = 5;

    expect(element.getAttribute("count")).toBe("2");

    await element.updateComplete;

    expect(element.updates).toBe(before + 1);
    expect(element.count).toBe(2);
    expect(element.step).toBe(4);
    expect(element.qty).toBe(5);
    expect(element.querySelector('[data-slot="label"]')?.textContent).toBe("count=2");
  });

  test("willUpdate runs synchronously and can clamp a value", async () => {
    const element = document.createElement("t-attrs") as AttrElement;
    document.body.append(element);
    await element.updateComplete;

    element.count = 42;

    expect(element.count).toBe(10);
    expect(element.will.at(-1)).toBe(42);

    await element.updateComplete;
    expect(element.querySelector('[data-slot="label"]')?.textContent).toBe("count=10");
  });

  test("flush and updated run in the documented order", async () => {
    const element = document.createElement("t-attrs") as AttrElement;
    document.body.append(element);
    await element.updateComplete;

    const before = element.afterUpdates;
    element.count = 5;
    element.flush();

    expect(element.afterUpdates).toBe(before + 1);
    await expect(element.updateComplete).resolves.toBeUndefined();
  });

  test("the built-in data property drives the default update", async () => {
    const element = document.createElement("t-data") as DataElement;
    element.data = { id: "first" };

    document.body.append(element);
    await element.updateComplete;

    expect(element.refs.value.textContent).toBe("first");

    const before = element.updates;
    element.data = { id: "second" };
    await element.updateComplete;

    expect(element.updates).toBe(before + 1);
    expect(element.refs.value.textContent).toBe("second");
  });

  test("a disconnect before the microtask cancels the patch but settles updateComplete", async () => {
    const element = document.createElement("t-data") as DataElement;
    document.body.append(element);
    await element.updateComplete;

    const before = element.updates;
    element.data = { id: "lost" };
    element.remove();

    await element.updateComplete;
    expect(element.updates).toBe(before);
  });

  test("guard drops callbacks from a previous mount", () => {
    const element = document.createElement("t-guard") as GuardElement;
    document.body.append(element);

    const first = element.capture();
    first("one");
    element.remove();
    first("stale");
    document.body.append(element);

    const second = element.capture();
    second("two");

    expect(element.log).toEqual(["one", "two"]);
  });

  test("refAs narrows a child and rejects the wrong class", () => {
    const element = document.createElement("t-parent-element") as ParentElement;
    document.body.append(element);

    expect(element.child()).toBeInstanceOf(ChildElement);
    expect(() => element.wrong()).toThrow(/not ParentElement/);

    element.remove();
  });

  test("adopt projects authored children into named targets", () => {
    const element = document.createElement("t-adopt") as AdoptElement;
    element.innerHTML = `<span slot="header">Title</span><p slot="body">Body</p>`;

    document.body.append(element);

    expect(element.querySelector('[data-slot-target="header"]')?.textContent).toBe("Title");
    expect(element.querySelector('[data-slot-target="body"]')?.textContent).toBe("Body");
    expect(element.querySelector("slot")).toBeNull();

    element.remove();
  });

  test("projectSlot replaces a target without cloning projected nodes", () => {
    const element = document.createElement("t-adopt") as AdoptElement;
    document.body.append(element);
    const first = document.createElement("strong");
    const second = document.createElement("em");
    first.textContent = "First";
    second.textContent = "Second";

    element.project([first, second]);
    expect(element.querySelectorAll('[data-slot-target="body"] > *')).toEqual([first, second]);

    element.project(second);
    expect(element.querySelectorAll('[data-slot-target="body"] > *')).toEqual([second]);

    element.project(null);
    expect(element.querySelector('[data-slot-target="body"]')?.childNodes).toHaveLength(0);
    element.remove();
  });
});

describe("BaseElement.define", () => {
  test("validates the tag/template pair and static emits", () => {
    class Mismatch extends BaseElement {
      static tag = "a";
      static template = new BaseTemplate(template("b", "<i></i>"));
    }

    expect(() => BaseElement.define(Mismatch)).toThrow(/does not match template id/);

    class NoTag extends BaseElement {}
    expect(() => BaseElement.define(NoTag)).toThrow(/static tag or static template/);
  });

  test("is idempotent", () => {
    expect(BaseElement.define(AttrElement)).toBe("t-attrs");
    expect(BaseElement.define(AttrElement)).toBe("t-attrs");
  });
});
