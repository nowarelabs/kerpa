import { describe, expect, it } from "vite-plus/test";

import { createI18n, I18n } from "../src/Catalog.js";

describe("I18n translation", () => {
  it("translates a key and interpolates params", () => {
    const i18n = new I18n({
      locale: "en",
      catalog: { "cart.empty": "Your cart is empty", "cart.greet": "Hi {name}" },
    });

    expect(i18n.t("cart.empty")).toBe("Your cart is empty");
    expect(i18n.t("cart.greet", { name: "Ada" })).toBe("Hi Ada");
  });

  it("returns the key when nothing matches", () => {
    const i18n = new I18n({ locale: "en", catalog: {} });

    expect(i18n.t("missing.key")).toBe("missing.key");
    expect(i18n.has("missing.key")).toBe(false);
  });

  it("leaves an unknown placeholder in place", () => {
    const i18n = new I18n({ locale: "en", catalog: { greet: "Hi {name}" } });

    expect(i18n.t("greet")).toBe("Hi {name}");
  });

  it("falls back to the fallback locale", () => {
    const i18n = new I18n({
      locale: "fr",
      fallback: "en",
      catalogs: { en: { hello: "Hello" }, fr: {} },
    });

    expect(i18n.t("hello")).toBe("Hello");
    expect(i18n.has("hello")).toBe(true);
  });

  it("registers a locale after construction and switches to it", () => {
    const i18n = new I18n({ locale: "en", catalog: { hi: "Hi" } });
    i18n.add("fr", { hi: "Salut" });

    i18n.locale = "fr";

    expect(i18n.locale).toBe("fr");
    expect(i18n.t("hi")).toBe("Salut");
  });

  it("createI18n returns a working I18n", () => {
    const i18n = createI18n({ locale: "en", catalog: { hi: "Hi" } });

    expect(i18n).toBeInstanceOf(I18n);
    expect(i18n.t("hi")).toBe("Hi");
  });
});

describe("I18n plurals", () => {
  const i18n = new I18n({
    locale: "en",
    catalog: { "cart.items": { one: "{count} item", other: "{count} items" } },
  });

  it("selects the CLDR category by count", () => {
    expect(i18n.p("cart.items", 1)).toBe("1 item");
    expect(i18n.p("cart.items", 4)).toBe("4 items");
  });

  it("falls back to a plain string when the message has no forms", () => {
    const plain = new I18n({ locale: "en", catalog: { "cart.items": "{count} items" } });

    expect(plain.p("cart.items", 2)).toBe("2 items");
  });

  it("falls back to other, then to the key", () => {
    const other = new I18n({ locale: "en", catalog: { "cart.items": { other: "some items" } } });

    expect(other.p("cart.items", 1)).toBe("some items");
    expect(i18n.p("missing", 1)).toBe("missing");
  });
});

describe("I18n formatting", () => {
  const i18n = new I18n({ locale: "en-US" });

  it("formats numbers under the active locale", () => {
    expect(
      i18n.number(1234.5, { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    ).toBe("1234.50");
  });

  it("formats money in the requested currency", () => {
    expect(i18n.money(12.5, "USD")).toBe("$12.50");
  });

  it("formats a date under the active locale", () => {
    expect(
      i18n.date(Date.UTC(2020, 0, 2), {
        timeZone: "UTC",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }),
    ).toBe("01/02/2020");
  });

  it("joins a list with the locale separator", () => {
    expect(i18n.list(["a", "b", "c"])).toBe("a, b, and c");
  });
});

describe("I18n.negotiate", () => {
  it("picks an exact match", () => {
    expect(I18n.negotiate("fr", ["en", "fr"], "en")).toBe("fr");
  });

  it("falls back to the base language of a regional tag", () => {
    expect(I18n.negotiate("fr-CA,fr;q=0.9,en;q=0.8", ["en", "fr"], "en")).toBe("fr");
  });

  it("honours quality values", () => {
    expect(I18n.negotiate("de;q=0.9,fr;q=1.0", ["fr", "de"], "en")).toBe("fr");
  });

  it("matches an available regional variant by prefix", () => {
    expect(I18n.negotiate("en-GB", ["en-US"], "fr")).toBe("en-US");
  });

  it("treats q=0 as unacceptable and ignores other parameters", () => {
    expect(I18n.negotiate("de;q=0,fr;q=0.5", ["de", "fr"], "en")).toBe("fr");
    expect(I18n.negotiate("de;q=0.9;level=1,fr;q=0.8", ["fr", "de"], "en")).toBe("de");
  });

  it("accepts any language when the header is a wildcard", () => {
    expect(I18n.negotiate("*", ["en", "fr"], "fr")).toBe("fr");
    expect(I18n.negotiate("*;q=0.1,de;q=0.9", ["de", "fr"], "en")).toBe("de");
  });

  it("uses the fallback when nothing matches", () => {
    expect(I18n.negotiate("de,ja;q=0.5", ["en", "fr"], "en")).toBe("en");
  });
});
