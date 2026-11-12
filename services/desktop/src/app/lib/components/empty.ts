// <kerpa-empty icon="cart" heading="No items yet" sub="Tap a product...">
//
// Shared empty-state box: a muted icon in a circle, a title and an optional
// hint. Use it wherever a list, table or panel has nothing to show so the
// message looks the same everywhere.
//
// Parameters are attributes (so they also work from HTML):
//   icon    — name from the icon set (default "box")
//   heading — the short title
//   sub     — optional hint shown under the title

import { render } from "../ui/dom.ts";
import { icon } from "../ui/icons.ts";

export class KerpaEmpty extends HTMLElement {
  static observedAttributes = ["icon", "heading", "sub"];

  connectedCallback(): void {
    this.paint();
  }

  attributeChangedCallback(): void {
    if (this.isConnected) this.paint();
  }

  private paint(): void {
    this.replaceChildren(
      render("kerpa-empty", {
        icon: icon(this.getAttribute("icon") || "box"),
        title: this.getAttribute("heading") ?? "",
        sub: this.getAttribute("sub") ?? "",
      }),
    );
  }
}
