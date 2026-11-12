// Base for authenticated, hash-routed application shells.
//
// A router is a layout whose views are routes. Declaring a route is enough to
// mount its view, register its custom element and gate it behind the store:
//
//   - `public` routes are reachable while signed out.
//   - every other route requires `store.signedIn`.
//   - `access` is checked through `store.can(access)`.
//
// The routes also replace the hand-maintained element map: a route's `element`
// constructor is registered before its view is created, through the same
// `Kerpa<Name>` -> `<kerpa-name>` convention used everywhere else.
//
// @example
// ```ts
// class KerpaApp extends BaseRouter {
//   protected get elements() {
//     return [KerpaEmpty];
//   }
//
//   protected get routes() {
//     return [
//       { id: "login", element: KerpaLogin, signIn: true, public: true },
//       { id: "sales", element: KerpaSales, home: true },
//       { id: "staff", element: KerpaStaff, access: "staff.manage" },
//     ];
//   }
// }
// ```

import {
  defineElements,
  elementNameOf,
  type KerpaElementClass,
} from "../components/define.ts";
import { BaseLayout, type LayoutView } from "../layout/base.ts";

export interface Route {
  /** Route id, derived from the URL hash: `#/sales`. */
  id: string;

  /** View component. Registered automatically and used for the tag. */
  element?: KerpaElementClass;

  /** Custom element tag; defaults to the element's name or `kerpa-<id>`. */
  tag?: string;

  /** Reachable while signed out. */
  public?: boolean;

  /** Permission action required, checked through `store.can(access)`. */
  access?: string;

  /** Landing route after sign-in. */
  home?: boolean;

  /** Route shown while signed out. */
  signIn?: boolean;

  /** Route shown when `access` is denied. */
  forbidden?: boolean;
}

export abstract class BaseRouter extends BaseLayout {
  private currentRoute: Route | null = null;
  private authReady = false;

  /** Extra elements to register beyond the route views. */
  protected get elements(): readonly KerpaElementClass[] {
    return [];
  }

  /** Routes hosted by this router, in mount order. */
  protected get routes(): readonly Route[] {
    return [];
  }

  /** Routes drive the view list; override only for non-route views. */
  protected get views(): readonly LayoutView[] {
    return this.routes.map((route) => ({
      id: route.id,
      tag: this.routeTag(route),
    }));
  }

  /** Route backing the visible view, or null before the first resolve. */
  get route(): Route | null {
    return this.currentRoute;
  }

  /** Landing route after sign-in. Defaults to the first protected route. */
  protected get homeRoute(): string {
    return (
      this.routes.find((route) => route.home)?.id ??
      this.routes.find((route) => !route.public)?.id ??
      this.routes[0]?.id ??
      ""
    );
  }

  /** Route shown while signed out. Defaults to the first public route. */
  protected get signInRoute(): string {
    return (
      this.routes.find((route) => route.signIn)?.id ??
      this.routes.find((route) => route.public)?.id ??
      ""
    );
  }

  /** Route shown when access is denied. Defaults to the landing route. */
  protected get forbiddenRoute(): string {
    return this.routes.find((route) => route.forbidden)?.id ?? this.homeRoute;
  }

  protected onBeforeBuild(): void {
    const routeElements = this.routes.flatMap((route) =>
      route.element ? [route.element] : [],
    );
    defineElements(...this.elements, ...routeElements);
  }

  protected onLayoutBuild(): void {
    window.addEventListener("hashchange", this.handleHashChange);
    void this.store.authenticate().finally(() => {
      this.authReady = true;
      this.applyRoute();
    });
  }

  protected onLayoutUpdate(): void {
    this.applyRoute();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("hashchange", this.handleHashChange);
  }

  /** Navigate to a route id, updating the URL hash. */
  navigate(id: string, replace = false): void {
    if (!this.routes.some((route) => route.id === id)) return;

    const hash = this.routeHash(id);
    if (window.location.hash === hash) {
      this.applyRoute();
      return;
    }

    if (replace) {
      window.history.replaceState(null, "", hash);
      this.applyRoute();
    } else {
      window.location.hash = hash;
    }
  }

  /** Runs after the visible route changes. */
  protected onRouteChange(_route: Route): void {}

  /** Runs when the session cannot enter a route. */
  protected onRouteDenied(_route: Route): void {}

  /** Tag for a route's view. */
  protected routeTag(route: Route): string {
    if (route.tag) return route.tag;
    if (route.element) return elementNameOf(route.element);
    return `${this.viewTagPrefix}${route.id}`;
  }

  private readonly handleHashChange = (): void => {
    this.applyRoute();
  };

  private applyRoute(): void {
    const route = this.resolveRoute();
    if (!route) return;

    this.replaceHash(route.id);

    if (this.currentRoute?.id === route.id) {
      this.currentRoute = route;
      return;
    }

    this.currentRoute = route;
    this.showView(route.id);
    this.emit("route-change", route);
    this.onRouteChange(route);
  }

  private resolveRoute(): Route | null {
    const routes = this.routes;
    if (!routes.length) return null;

    const requested = this.routeFromHash();
    const route =
      routes.find((candidate) => candidate.id === requested) ??
      routes.find((candidate) => candidate.id === this.homeRoute) ??
      routes[0]!;

    if (!this.authReady) return route;

    const redirect = this.redirectFor(route);
    if (redirect && redirect !== route.id) {
      this.replaceHash(redirect);
      this.applyRoute();
      return null;
    }

    return route;
  }

  private redirectFor(route: Route): string | null {
    if (!this.store.signedIn && !route.public) {
      this.onRouteDenied(route);
      return this.existingRoute(this.signInRoute);
    }

    if (this.store.signedIn && route.signIn) {
      return this.existingRoute(this.homeRoute);
    }

    if (route.access && !this.store.can(route.access)) {
      this.onRouteDenied(route);
      return this.existingRoute(this.forbiddenRoute);
    }

    return null;
  }

  private existingRoute(id: string): string | null {
    return id && this.routes.some((route) => route.id === id) ? id : null;
  }

  private routeFromHash(): string {
    const raw = window.location.hash.replace(/^#\/?/, "").split("?")[0] ?? "";
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }

  private routeHash(id: string): string {
    return `#/${id}`;
  }

  private replaceHash(id: string): void {
    const hash = this.routeHash(id);
    if (window.location.hash !== hash) {
      window.history.replaceState(null, "", hash);
    }
  }
}
