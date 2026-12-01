// Element live updates.
//
// A Kerpa element patches its own DOM. When the data it reads lives in a shared
// source, the element only needs to queue an update when that source changes.
// The source is either an `EventTarget` that emits `"change"` (a dataset, the
// session) or a `Readable` from `@kerpa/core` (a query, a selector).

import type { BaseElement, Readable } from "@kerpa/core";

export type LiveSource = EventTarget | Readable<unknown>;

/**
 * Queue a `BaseElement` update whenever `source` changes.
 *
 * Call from `build()`: the effect attaches when the element connects and
 * detaches when it leaves the document, so a moved row never leaks a listener.
 */
export function liveUpdates<TData, TRefs>(
  host: BaseElement<TData, TRefs>,
  source: LiveSource,
): void {
  host.effect((element) => {
    const onChange = (): void => element.requestUpdate();

    if (source instanceof EventTarget) {
      source.addEventListener("change", onChange);
      return () => source.removeEventListener("change", onChange);
    }

    return source.subscribe(onChange);
  });
}
