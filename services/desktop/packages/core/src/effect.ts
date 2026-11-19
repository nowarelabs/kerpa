// Lifecycle-bound resources.
//
// `BaseEffect` is a leaf resource with one `dispose()`. `BaseController` is a
// reusable behavior attached to a host, usually built from several effects.
// Both register on a host and are torn down LIFO. The host owns the ordering;
// the resource only owns its own attach/detach pair.
//
// Effects attach only after the host connects and detach on disconnect, so a
// row moved by keyed reconciliation keeps its state, and a row removed from the
// document releases everything exactly once.

/** Cancels whatever the effect activated. */
export type Dispose = () => void;

/** A unit the host can attach and detach, in registration order. */
export interface Attachment {
  attach(): void;
  detach(): void;
}

/**
 * Leaf resource: subscription, timer, observer, DOM listener.
 *
 * Subclasses implement `activate` and return the cleanup for whatever they
 * created. `attach` is idempotent: a re-mount only attaches when currently
 * detached.
 */
export abstract class BaseEffect<THost extends Element = Element> {
  #host?: THost;
  #controller?: AbortController;
  #dispose?: Dispose;

  /** Attach once. Repeated calls before `detach()` are ignored. */
  attach(host: THost): void {
    if (this.#host) return;

    const controller = new AbortController();
    this.#host = host;
    this.#controller = controller;

    const dispose = this.activate(host, controller.signal);
    this.#dispose = typeof dispose === "function" ? dispose : undefined;
  }

  /** Detach once, in dispose-then-abort order. Repeated calls are ignored. */
  detach(): void {
    const host = this.#host;
    if (!host) return;

    const dispose = this.#dispose;
    const controller = this.#controller;

    this.#host = undefined;
    this.#controller = undefined;
    this.#dispose = undefined;

    dispose?.();
    controller?.abort();
  }

  /** True while the effect owns its resource. */
  get attached(): boolean {
    return this.#host !== undefined;
  }

  /** The host this effect is attached to, or `undefined`. */
  protected get host(): THost | undefined {
    return this.#host;
  }

  /** Create the resource and return its disposal. */
  protected abstract activate(host: THost, signal: AbortSignal): Dispose | void;
}

/** An effect written inline as a function. */
export class FunctionEffect<THost extends Element = Element> extends BaseEffect<THost> {
  readonly #activate: (host: THost, signal: AbortSignal) => Dispose | void;

  constructor(activate: (host: THost, signal: AbortSignal) => Dispose | void) {
    super();
    this.#activate = activate;
  }

  protected override activate(host: THost, signal: AbortSignal): Dispose | void {
    return this.#activate(host, signal);
  }
}

/** Anything `effect()` accepts. */
export type EffectLike<THost extends Element = Element> =
  | BaseEffect<THost>
  | ((host: THost, signal: AbortSignal) => Dispose | void);

/**
 * Reusable behavior attached to one host: focus trap, outside-click dismissal,
 * drag, popover positioning, form validation.
 *
 * A controller usually owns effects and exposes methods to the host. It has its
 * own LIFO list, and the host treats the whole controller as one attachment, so
 * a controller's inner resources can never outlive the controller.
 */
export abstract class BaseController<THost extends Element = Element> {
  #host?: THost;
  #controller?: AbortController;
  #attachments: Attachment[] = [];

  /** Attach to a host. Re-attaching detaches the previous host first. */
  attach(host: THost): void {
    if (this.#host) this.detach();

    const controller = new AbortController();
    this.#host = host;
    this.#controller = controller;
    this.onAttach(host, controller.signal);
  }

  /** Detach from the current host, tearing down inner resources LIFO. */
  detach(): void {
    if (!this.#host) return;

    for (let index = this.#attachments.length - 1; index >= 0; index -= 1) {
      this.#attachments[index].detach();
    }

    const controller = this.#controller;
    this.#host = undefined;
    this.#controller = undefined;

    this.onDetach();
    controller?.abort();
  }

  /** True while the controller is attached. */
  get attached(): boolean {
    return this.#host !== undefined;
  }

  /** The host element, available only while attached. */
  protected get host(): THost {
    if (!this.#host) throw new Error(`${this.constructor.name} is not attached`);
    return this.#host;
  }

  /** The controller's abort signal, available only while attached. */
  protected get signal(): AbortSignal {
    if (!this.#controller) throw new Error(`${this.constructor.name} is not attached`);
    return this.#controller.signal;
  }

  /** Register a leaf effect owned by this controller. */
  protected effect(effect: EffectLike<THost>): BaseEffect<THost> {
    const leaf = toEffect(effect);
    const attachment: Attachment = {
      attach: () => {
        const host = this.#host;
        if (host && !leaf.attached) leaf.attach(host);
      },
      detach: () => leaf.detach(),
    };

    this.#attachments.push(attachment);
    const host = this.#host;
    if (host) attachment.attach();

    return leaf;
  }

  /** Runs after the host is recorded and the signal is live. */
  protected onAttach(_host: THost, _signal: AbortSignal): void {}

  /** Runs after inner effects detach, before the signal aborts. */
  protected onDetach(): void {}
}

/** Normalise `effect()` input to a `BaseEffect`. */
export function toEffect<THost extends Element>(effect: EffectLike<THost>): BaseEffect<THost> {
  return effect instanceof BaseEffect ? effect : new FunctionEffect(effect);
}

/** Run attachments in reverse registration order. */
export function disposeAll(attachments: readonly Attachment[]): void {
  for (let index = attachments.length - 1; index >= 0; index -= 1) {
    attachments[index].detach();
  }
}
