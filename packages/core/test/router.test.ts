import { describe, expect, test } from "vite-plus/test";

import { BaseRouter, type Route, type WindowLike } from "../src/index.js";

class FakeWindow implements WindowLike {
  location = {
    pathname: "/",
    search: "",
    hash: "",
    href: "http://kerpa.test/",
  };

  pushed: string[] = [];
  replaced: string[] = [];
  listeners = new Set<() => void>();

  history = {
    pushState: (_data: unknown, _unused: string, url?: string | URL | null) => {
      this.navigate(String(url), "push");
    },
    replaceState: (_data: unknown, _unused: string, url?: string | URL | null) => {
      this.navigate(String(url), "replace");
    },
  };

  addEventListener(_type: "popstate", listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: "popstate", listener: () => void): void {
    this.listeners.delete(listener);
  }

  pop(): void {
    for (const listener of Array.from(this.listeners)) listener();
  }

  private navigate(url: string, kind: "push" | "replace"): void {
    const parsed = new URL(url, this.location.href);
    this.location = {
      pathname: parsed.pathname,
      search: parsed.search,
      hash: parsed.hash,
      href: parsed.href,
    };

    if (kind === "push") this.pushed.push(parsed.pathname);
    else this.replaced.push(parsed.pathname);
  }
}

class TestRouter extends BaseRouter {
  routes: string[] = [];

  protected override onRoute(route: Route): void {
    this.routes.push(route.pathname);
  }
}

describe("BaseRouter", () => {
  test("start resolves the current route and popstate keeps listening", () => {
    const window = new FakeWindow();
    window.location = {
      pathname: "/sell",
      search: "",
      hash: "",
      href: "http://kerpa.test/sell",
    };

    const router = new TestRouter({ window });
    const stop = router.start();

    expect(router.routes).toEqual(["/sell"]);

    window.location = {
      pathname: "/cart",
      search: "",
      hash: "",
      href: "http://kerpa.test/cart",
    };
    window.pop();

    expect(router.routes).toEqual(["/sell", "/cart"]);

    stop();
    window.pop();
    expect(router.routes).toEqual(["/sell", "/cart"]);
  });

  test("go pushes or replaces and resolves the route", () => {
    const window = new FakeWindow();
    const router = new TestRouter({ window });

    router.go("/a");
    router.go("/b", { replace: true });

    expect(window.pushed).toEqual(["/a"]);
    expect(window.replaced).toEqual(["/b"]);
    expect(router.routes).toEqual(["/a", "/b"]);
    expect(router.route.pathname).toBe("/b");
  });

  test("subscribers receive the resolved route", () => {
    const window = new FakeWindow();
    const router = new TestRouter({ window });
    const seen: string[] = [];

    const off = router.subscribe((route) => seen.push(route.pathname));
    router.go("/one");
    off();
    router.go("/two");

    expect(seen).toEqual(["/one"]);
  });
});
