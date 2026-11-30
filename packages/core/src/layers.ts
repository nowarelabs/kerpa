// The layered component chain.
//
// Each layer only widens what the class may read and write:
//
//   BaseElement  - own attrs/props, own DOM
//   BaseComponent - composes child elements
//   BaseSection  - receives Reader handles, writes child props
//   BaseLayout   - owns structural slots / Light-DOM adoption
//   BasePage     - reads route state, holds Transport, invokes Commands
//   BaseApp      - owns app-wide services, theme and router configuration
//
// The chain is linear on purpose: a page is a layout with a route and command
// capability, and an app is a page with application-wide services.

import { BaseElement } from "./element.js";
import { BaseTransport, type CommandInput } from "./state.js";

export class BaseComponent<
  TData = unknown,
  TRefs = Record<string, HTMLElement>,
> extends BaseElement<TData, TRefs> {}

export class BaseSection<
  TData = unknown,
  TRefs = Record<string, HTMLElement>,
> extends BaseComponent<TData, TRefs> {
  /**
   * Project authored Light-DOM children into matching template targets.
   *
   * Call from `build()` before any code that expects the adopted nodes:
   *
   * ```ts
   * build(): void {
   *   this.adopt();
   *   this.refs.body.append(...);
   * }
   * ```
   *
   * Authored children name their target with `slot="header"` (standard HTML)
   * or `data-slot-target="header"`. A target is a node in the stamped template
   * marked `data-slot-target="header"` or a `<slot name="header">`.
   */
  protected adopt(): void {
    const nodes = this.takeAuthored();
    if (nodes.length === 0) return;

    for (const node of nodes) {
      const element = node as Element;
      const slot =
        typeof element.getAttribute === "function"
          ? (element.getAttribute("slot") ?? element.getAttribute("data-slot-target") ?? "")
          : "";
      const name = slot.trim() || "default";
      const target = this.#slotTarget(name);

      if (!target) {
        if (name === "default") {
          this.append(node);
          continue;
        }
        throw new Error(
          `<${this.tagName.toLowerCase()}> has no data-slot-target="${name}" for adopted content`,
        );
      }

      target.append(node);
    }
  }

  /** Replace a named template target while preserving projected node identity. */
  protected projectSlot(name: string, nodes: Node | readonly Node[] | null): void {
    const target = this.#slotTarget(name);
    if (!target) {
      throw new Error(
        `<${this.tagName.toLowerCase()}> has no data-slot-target="${name}" for projected content`,
      );
    }
    const projected = nodes == null ? [] : Array.isArray(nodes) ? nodes : [nodes as Node];
    const current = Array.from(target.childNodes);
    if (
      current.length === projected.length &&
      current.every((node, index) => node === projected[index])
    ) {
      return;
    }
    target.replaceChildren(...projected);
  }

  #slotTarget(name: string): Element | null {
    const explicit = this.querySelector(`[data-slot-target="${name}"]`);
    if (explicit) return explicit;

    if (name === "default") return this.querySelector("slot:not([name])");
    return this.querySelector(`slot[name="${name}"]`);
  }
}

export class BaseLayout<TData = unknown, TRefs = Record<string, HTMLElement>> extends BaseSection<
  TData,
  TRefs
> {}

export class BasePage<TData = unknown, TRefs = Record<string, HTMLElement>> extends BaseLayout<
  TData,
  TRefs
> {
  /** Set by the app/layout before the page handles an intent. */
  transport?: BaseTransport<any>;

  /**
   * Invoke a Command through the page's Transport and call its result hooks.
   *
   * `CompleteSaleCommand` resolves to `onCompleteSaleSuccess(result, payload)`
   * or `onCompleteSaleError(error, payload)` when those methods exist.
   */
  protected async do<TPayload, TResult>(
    command: CommandInput<TPayload, TResult>,
    payload: TPayload,
  ): Promise<TResult> {
    if (!this.transport) {
      throw new Error(`<${this.tagName.toLowerCase()}> has no transport; set it before this.do()`);
    }

    const ctor = typeof command === "function" ? command : command.constructor;
    const name = ctor.name.replace(/Command$/, "");
    let result: TResult;

    try {
      result = await this.transport.do(command, payload);
    } catch (error) {
      await this.#hook(`on${name}Error`, error, payload);
      throw error;
    }

    await this.#hook(`on${name}Success`, result, payload);
    return result;
  }

  async #hook(name: string, ...args: unknown[]): Promise<void> {
    const hook = (this as unknown as Record<string, unknown>)[name];
    if (typeof hook === "function") await hook.call(this, ...args);
  }
}

export class BaseApp<TData = unknown, TRefs = Record<string, HTMLElement>> extends BasePage<
  TData,
  TRefs
> {
  /** App-wide singletons: router, theme, store handles, configuration. */
  readonly services = new Map<string, unknown>();

  /** Read a required service; a missing service is a startup error. */
  service<T>(key: string): T {
    if (!this.services.has(key)) {
      throw new Error(`<${this.tagName.toLowerCase()}> has no service "${key}"`);
    }
    return this.services.get(key) as T;
  }

  /** Register a service and return it. */
  provide<T>(key: string, value: T): T {
    this.services.set(key, value);
    return value;
  }
}
