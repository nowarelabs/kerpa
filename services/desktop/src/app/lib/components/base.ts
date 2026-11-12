// Base for every Kerpa custom element.
//
// Conventions:
//  - The template id defaults to the tag name: <kerpa-empty> clones
//    <template id="kerpa-empty">. Return "" from `templateId` for elements
//    that build their DOM in code.
//  - `componentClass` is added to the host once in build(), so callers can
//    still pass their own classes from HTML.
//  - `build()`/`update()` are the custom-element lifecycle. Subclasses
//    implement `onBuild()`, `onUpdate()` and `onAttributeChange()` instead of
//    overriding them, which keeps the wiring and the render code apart.
//  - Leaf controls that never read the store set `live = false`.

import { defineElement, toElementName, type KerpaElementClass } from "./define.ts";
import { KerpaElement } from "./element.ts";

export abstract class BaseComponent extends KerpaElement {
  /** Custom element tag for this class: `KerpaSales` -> `kerpa-sales`. */
  static get elementName(): string {
    return toElementName(this.name);
  }

  /** Register this class with the custom-element registry. */
  static define(this: KerpaElementClass): void {
    defineElement(this);
  }

  private ready = false;

  /** Root classes added to the host on build. */
  protected get componentClass(): string {
    return "";
  }

  /**
   * Template cloned into the host on build.
   * Defaults to the tag name; return "" to build without a template.
   */
  protected get templateId(): string {
    return this.tagName.toLowerCase();
  }

  /** True once the template is mounted and attributes can be patched. */
  protected get isReady(): boolean {
    return this.ready;
  }

  build(): void {
    this.onBeforeBuild();
    const classes = this.componentClass.trim();
    if (classes) this.classList.add(...classes.split(/\s+/));
    const id = this.templateId;
    if (id) this.useTemplate(id);
    this.ready = true;
    this.onBuild();
  }

  update(): void {
    if (this.ready) this.onUpdate();
  }

  attributeChangedCallback(
    name: string,
    oldValue: string | null,
    newValue: string | null,
  ): void {
    if (this.ready) this.onAttributeChange(name, oldValue, newValue);
  }

  /** Runs before the template is cloned, e.g. to save light-DOM children. */
  protected onBeforeBuild(): void {}

  /** Runs once, after the template is mounted. */
  protected onBuild(): void {}

  /** Runs on every store change and after the first build. */
  protected onUpdate(): void {}

  /** Runs when an observed attribute changes after build. */
  protected onAttributeChange(
    _name: string,
    _oldValue: string | null,
    _newValue: string | null,
  ): void {}

  /** Dispatch a bubbling, composed component event. */
  protected emit<T>(type: string, detail: T): void {
    this.dispatchEvent(
      new CustomEvent<T>(type, { detail, bubbles: true, composed: true }),
    );
  }

  /** Set the text of a data-ref node. */
  protected setText(
    name: string,
    value: string | number | boolean | null | undefined,
  ): void {
    this.ref(name).textContent = value == null ? "" : String(value);
  }

  /** Show or hide a data-ref node. */
  protected setHidden(name: string, hidden: boolean): void {
    this.ref(name).hidden = hidden;
  }

  /**
   * Copy the named host attributes onto a native control, removing them from
   * the control when absent on the host. This is the common case for inputs,
   * selects and buttons that forward `name`, `value`, `placeholder`, etc.
   */
  protected forwardAttributes(
    target: Element | null,
    names: readonly string[],
  ): void {
    if (!target) return;
    for (const name of names) {
      const value = this.getAttribute(name);
      if (value === null) target.removeAttribute(name);
      else target.setAttribute(name, value);
    }
  }
}
