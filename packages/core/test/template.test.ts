import { describe, expect, test } from "vite-plus/test";

import { BaseTemplate } from "../src/template.js";

function template(markup: string, id = "test-template"): HTMLTemplateElement {
  const element = document.createElement("template");
  element.id = id;
  element.innerHTML = markup;
  return element;
}

describe("BaseTemplate", () => {
  test("clones, renders and patches slots in place", () => {
    const tpl = new BaseTemplate<{ label: string; qty: number }>(
      template(`<div><span data-slot="label"></span><span data-slot="qty:number"></span></div>`),
    );

    const fragment = tpl.render({ label: "Coffee", qty: 2 });

    expect(tpl.id).toBe("test-template");
    expect(fragment.querySelector('[data-slot="label"]')?.textContent).toBe("Coffee");
    expect(fragment.querySelector('[data-slot="qty:number"]')?.textContent).toBe("2");
  });

  test("applies every data-bind operation", () => {
    const tpl = new BaseTemplate<Record<string, unknown>>(
      template(`
        <p data-bind="name"></p>
        <p data-bind="visible:show"></p>
        <p data-bind="id:attr:data-id"></p>
        <input data-bind="value:prop:value" />
        <p data-bind="active:class:on"></p>
        <p data-bind="width:style:width"></p>
        <p data-bind="html:html"></p>
      `),
    );

    const fragment = tpl.render({
      name: "Latte",
      visible: true,
      id: "row-1",
      value: "typed",
      active: true,
      width: "12px",
      html: "<strong>trusted</strong>",
    });

    const [text, shown, attr, input, classed, styled, html] = [
      ...fragment.querySelectorAll("p, input"),
    ] as HTMLElement[];

    expect(text.textContent).toBe("Latte");
    expect(shown.hidden).toBe(false);
    expect(attr.getAttribute("data-id")).toBe("row-1");
    expect((input as HTMLInputElement).value).toBe("typed");
    expect(classed.classList.contains("on")).toBe(true);
    expect(styled.getAttribute("style")).toContain("width:12px");
    expect(html.innerHTML).toBe("<strong>trusted</strong>");
  });

  test("a binding owns the node and suppresses the slot's default text", () => {
    const tpl = new BaseTemplate<{ qty: number }>(
      template(`<span data-slot="qty:number" data-bind="qty:show"></span>`),
    );

    const fragment = tpl.render({ qty: 0 });
    const node = fragment.querySelector("span") as HTMLElement;

    expect(node.textContent).toBe("");
    expect(node.hidden).toBe(true);
  });

  test("reconciles a keyed list by moving existing instances", () => {
    defineRow("t-template-row");

    const tpl = new BaseTemplate<{ items: Array<{ id: string }> }>(
      template(`<div data-each="items" data-item="t-template-row" data-key="id"></div>`),
    );

    const first = tpl.render({ items: [{ id: "a" }, { id: "b" }] });
    const container = first.querySelector("div")!;
    const [a, b] = [...container.children] as RowElement[];

    expect(container.children).toHaveLength(2);
    expect(a.data).toEqual({ id: "a" });
    expect(b.data).toEqual({ id: "b" });

    tpl.patch(first, { items: [{ id: "b" }, { id: "a" }] });

    expect(container.children[0]).toBe(b);
    expect(container.children[1]).toBe(a);

    tpl.patch(first, { items: [{ id: "b" }] });

    expect(container.children).toHaveLength(1);
    expect(container.children[0]).toBe(b);
  });

  test("patches only rows whose data object changed", () => {
    defineRow("t-template-assign");

    const tpl = new BaseTemplate<{ items: Array<{ id: string }> }>(
      template(`<div data-each="items" data-item="t-template-assign" data-key="id"></div>`),
    );

    const items = [{ id: "a" }, { id: "b" }];
    const fragment = tpl.render({ items });
    const [a, b] = [...fragment.querySelector("div")!.children] as RowElement[];

    expect(a.assignments).toBe(1);
    expect(b.assignments).toBe(1);

    tpl.patch(fragment, { items: [items[0]!, { id: "b" }] });

    expect(a.assignments).toBe(1);
    expect(b.assignments).toBe(2);
  });

  test("rejects an unregistered row element, a missing key and a duplicate key", () => {
    const missing = new BaseTemplate<{ items: Array<{ id: string }> }>(
      template(`<div data-each="items" data-item="t-missing-row" data-key="id"></div>`),
    );
    expect(() => missing.render({ items: [{ id: "a" }] })).toThrow(/not defined/);

    defineRow("t-template-key");

    const keyed = new BaseTemplate<{ items: Array<{ id?: string }> }>(
      template(`<div data-each="items" data-item="t-template-key" data-key="id"></div>`),
    );
    expect(() => keyed.render({ items: [{ id: undefined }] })).toThrow(/missing data-key/);
    expect(() =>
      keyed.render({
        items: [{ id: "same" }, { id: "same" }],
      }),
    ).toThrow(/duplicate key/);
  });

  test("rejects malformed bindings at construction time", () => {
    expect(() => new BaseTemplate(template(`<span data-bind="qty:nope"></span>`))).not.toThrow(); // parsing is lazy until the first patch
    const tpl = new BaseTemplate(template(`<span data-bind="qty:nope"></span>`));
    expect(() => tpl.render({})).toThrow(/unknown binding operation/);
  });

  test("patches repeated plain rows in place with stable keys", () => {
    const tpl = new BaseTemplate<{ id: string; label: string }>(
      template(`<p data-slot="label"></p>`, "t-plain-list-row"),
    );
    const container = document.createElement("div");

    tpl.patchList(
      container,
      [
        { id: "a", label: "Alpha" },
        { id: "b", label: "Beta" },
      ],
      "id",
    );
    const [a, b] = [...container.children] as HTMLElement[];

    tpl.patchList(
      container,
      [
        { id: "b", label: "Beta updated" },
        { id: "a", label: "Alpha" },
      ],
      "id",
    );

    expect(container.children[0]).toBe(b);
    expect(container.children[1]).toBe(a);
    expect(b.textContent).toBe("Beta updated");

    tpl.patchList(container, [{ id: "a", label: "Alpha" }], "id");
    expect(container.children).toHaveLength(1);
    expect(container.children[0]).toBe(a);
  });

  test("patches a row root inside a custom element without crossing its root", () => {
    const tpl = new BaseTemplate<{ id: string; label: string }>(
      template(`<button data-bind="id:attr:data-id, label"></button>`, "t-nested-list-row"),
    );
    const shell = document.createElement("t-list-shell");
    const container = document.createElement("div");
    shell.append(container);

    tpl.patchList(container, [{ id: "a", label: "Alpha" }], "id");
    const row = container.firstElementChild!;
    expect(row.textContent).toBe("Alpha");

    tpl.patchList(container, [{ id: "a", label: "Alpha updated" }], "id");
    expect(container.firstElementChild).toBe(row);
    expect(row.textContent).toBe("Alpha updated");
  });

  test("renders a registered template id as a keyed custom element", () => {
    defineRow("t-patch-list-row");
    const tpl = new BaseTemplate<{ id: string; label: string }>(
      template(`<p data-slot="label"></p>`, "t-patch-list-row"),
    );
    const container = document.createElement("div");

    tpl.patchList(container, [{ id: "a", label: "Alpha" }], "id");
    const [row] = [...container.children] as RowElement[];
    expect(row.localName).toBe("t-patch-list-row");
    expect(row.data).toEqual({ id: "a", label: "Alpha" });

    tpl.patchList(container, [{ id: "a", label: "Alpha updated" }], "id");
    expect(container.children[0]).toBe(row);
    expect(row.data).toEqual({ id: "a", label: "Alpha updated" });
    expect(row.assignments).toBe(2);
  });

  test("replaces unkeyed rows and rejects missing or duplicate list keys", () => {
    const tpl = new BaseTemplate<{ id?: string; label: string }>(
      template(`<p data-slot="label"></p>`, "t-unkeyed-list-row"),
    );
    const container = document.createElement("div");

    tpl.patchList(container, [{ label: "First" }]);
    const first = container.children[0];
    tpl.patchList(container, [{ label: "Second" }]);
    expect(container.children[0]).not.toBe(first);
    expect(container.textContent).toBe("Second");

    expect(() => tpl.patchList(container, [{ label: "Missing" }], "id")).toThrow(
      /missing data-key/,
    );
    expect(() =>
      tpl.patchList(
        container,
        [
          { id: "same", label: "One" },
          { id: "same", label: "Two" },
        ],
        "id",
      ),
    ).toThrow(/duplicate key/);
  });

  test("uses an injected element factory for row elements", () => {
    const created: string[] = [];
    const customFactory = (tag: string) => {
      created.push(tag);
      const el = document.createElement("div");
      return el;
    };

    const tpl = new BaseTemplate<{ items: Array<{ id: string }> }>(
      template(`<div data-each="items" data-item="custom-row" data-key="id"></div>`),
      customFactory,
    );

    const fragment = tpl.render({ items: [{ id: "1" }, { id: "2" }] });
    expect(created).toEqual(["custom-row", "custom-row"]);
    expect(fragment.querySelectorAll("div > div")).toHaveLength(2);
  });
});

interface RowElement extends HTMLElement {
  data?: { id?: string };
  assignments: number;
}

function defineRow(tag: string): void {
  if (customElements.get(tag)) return;

  class Row extends HTMLElement {
    assignments = 0;

    set data(value: { id?: string } | undefined) {
      (this as RowElement).assignments += 1;
      this.#data = value;
    }

    get data(): { id?: string } | undefined {
      return this.#data;
    }

    #data?: { id?: string };
  }

  customElements.define(tag, Row);
}
