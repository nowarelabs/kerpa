// Typed events.
//
// `BaseEvent` is the root: it owns the `eventName` contract and the
// `CustomEvent` construction. `BaseUiEvent` is the upward intent event: it
// bubbles and is composed so a page can handle an intent emitted by a row deep
// in its tree without any intermediate wiring.
//
// A component declares every outbound event in `static emits`. `BaseElement`
// validates that list at registration and `emit()` rejects an undeclared event
// at runtime (diagnostic 1009). The mapper never sees TypeScript source, so this
// is the one rule that cannot be checked at build time.

/** Constructor shape for a class in `static emits`. */
export type EventConstructor<TDetail = any> = (new (detail: TDetail) => BaseEvent<TDetail>) & {
  readonly eventName: string;
};

const EVENT_NAME_PATTERN = /^[a-z][a-z0-9]*(?:[-:.][a-z0-9]+)*$/;

/**
 * Root of every Kerpa event.
 *
 * Concrete subclasses declare `static readonly eventName`. The constructor
 * accepts only the detail: bubbles/composed/cancelable are class policy, not
 * call-site policy, so every dispatch of one event type behaves identically.
 */
export abstract class BaseEvent<TDetail = unknown> extends CustomEvent<TDetail> {
  /** Stable event type used by `dispatchEvent` and `static on` maps. */
  static readonly eventName: string = "";

  /** Whether the event crosses component boundaries. */
  static readonly bubbles: boolean = false;

  /** Whether the event crosses a shadow boundary (irrelevant in Light DOM, kept for parity). */
  static readonly composed: boolean = true;

  /** Whether a listener may cancel the intent. */
  static readonly cancelable: boolean = false;

  constructor(detail: TDetail) {
    const ctor = new.target as unknown as {
      name?: string;
      eventName?: string;
      bubbles?: boolean;
      composed?: boolean;
      cancelable?: boolean;
    };
    const eventName = ctor.eventName;

    if (!eventName) {
      throw new Error(`${ctor.name || "BaseEvent"} must declare static eventName`);
    }
    if (!EVENT_NAME_PATTERN.test(eventName)) {
      throw new Error(`Invalid event name "${eventName}" on ${ctor.name || "BaseEvent"}`);
    }

    super(eventName, {
      detail,
      bubbles: ctor.bubbles ?? false,
      composed: ctor.composed ?? true,
      cancelable: ctor.cancelable ?? false,
    });
  }
}

/**
 * Upward UI intent: `LineRemove`, `CounterIncrement`, `CheckoutRequest`.
 *
 * UI events bubble by default so a page can observe an intent emitted by a
 * nested row. They are not cancelable: an intent is a notification, and
 * cancelling it would make parent and child disagree about what happened.
 */
export abstract class BaseUiEvent<TDetail = unknown> extends BaseEvent<TDetail> {
  static override readonly bubbles = true;
}

/** Validate every class in a `static emits` list. */
export function validateEmits(owner: string, emits: readonly EventConstructor[] | undefined): void {
  if (!emits) return;

  const seen = new Set<string>();
  for (const ctor of emits) {
    if (typeof ctor !== "function" || !(ctor.prototype instanceof BaseEvent)) {
      throw new Error(`${owner}: every static emits entry must extend BaseEvent`);
    }
    const eventName = ctor.eventName;
    if (!eventName) {
      throw new Error(`${owner}: ${ctor.name || "event"} must declare static eventName`);
    }
    if (seen.has(eventName)) {
      throw new Error(`${owner}: duplicate event name "${eventName}" in static emits`);
    }
    seen.add(eventName);
  }
}
