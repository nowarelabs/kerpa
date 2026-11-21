// URL synchronization.
//
// A router is not a component: it is a service the app owns and injects into
// pages. It reads `window.location`, writes `history`, and notifies subscribers
// on popstate. Tests supply a `WindowLike` instead of a real browser.

export interface Route {
  pathname: string;
  search: string;
  hash: string;
  href: string;
}

export interface WindowLike {
  location: {
    pathname: string;
    search: string;
    hash: string;
    href: string;
  };
  history: {
    pushState(data: unknown, unused: string, url?: string | URL | null): void;
    replaceState(data: unknown, unused: string, url?: string | URL | null): void;
  };
  addEventListener(type: "popstate", listener: () => void): void;
  removeEventListener(type: "popstate", listener: () => void): void;
}

export interface RouterOptions {
  /** Injectable window for tests or non-browser hosts. */
  window?: WindowLike;
}

/** Abstract URL ↔ route-parameter engine. */
export abstract class BaseRouter {
  readonly #window: WindowLike;
  #listeners = new Set<(route: Route) => void>();
  #popstate?: () => void;

  constructor(options: RouterOptions = {}) {
    this.#window = options.window ?? (globalThis as unknown as WindowLike);

    if (!this.#window?.location || !this.#window?.history || !this.#window?.addEventListener) {
      throw new Error("BaseRouter needs a window with location, history and addEventListener");
    }
  }

  /** The current URL split into route parts. */
  get route(): Route {
    const { pathname, search, hash, href } = this.#window.location;
    return { pathname, search, hash, href };
  }

  /** Start listening and resolve the current route once. */
  start(): () => void {
    if (!this.#popstate) {
      const listener = () => {
        this.onRoute(this.route);
        this.#notify();
      };
      this.#popstate = listener;
      this.#window.addEventListener("popstate", listener);
    }

    this.onRoute(this.route);
    return () => this.stop();
  }

  stop(): void {
    if (!this.#popstate) return;
    this.#window.removeEventListener("popstate", this.#popstate);
    this.#popstate = undefined;
  }

  subscribe(listener: (route: Route) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Push or replace a URL, then resolve it. */
  go(url: string | URL, options: { replace?: boolean } = {}): void {
    const href = String(url);

    if (options.replace) this.#window.history.replaceState({}, "", href);
    else this.#window.history.pushState({}, "", href);

    this.onRoute(this.route);
    this.#notify();
  }

  /** Re-resolve the current URL without writing history. */
  refresh(): void {
    this.onRoute(this.route);
    this.#notify();
  }

  /** Resolve a route into view state. */
  protected abstract onRoute(route: Route): void;

  #notify(): void {
    const route = this.route;
    for (const listener of Array.from(this.#listeners)) listener(route);
  }
}
