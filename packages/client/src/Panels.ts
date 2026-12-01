// Center/side panel visibility.
//
// A view owns two regions: a main list and a side detail. The active panel is
// application state; these helpers only translate it into the class pair the
// templates use, and open the side panel on a narrow screen.

import type { BaseElement } from "@kerpa/core";

/** The panel state a view exposes to its shell. */
export interface PanelState {
  panel: string;
  setPanel(panel: string): void;
}

/** Show or hide one panel region for the current view. */
export function togglePanel(host: Element, state: PanelState, selector: string, id: string): void {
  const panel = host.querySelector(selector);
  if (!panel) return;

  panel.classList.toggle("hidden", state.panel !== id);
  panel.classList.toggle("flex", state.panel === id);
}

/** On narrow screens, open the detail panel; otherwise rerender in place. */
export function revealDetailPanel<TData, TRefs>(
  host: BaseElement<TData, TRefs>,
  state: PanelState,
): void {
  if (matchMedia("(max-width: 1279px)").matches) state.setPanel("side");
  else host.requestUpdate();
}
