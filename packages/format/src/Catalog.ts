// Message catalogs and locale-aware formatting.
//
// `@kerpa/format` already formats a value under a display setting. This module
// adds the two things a multi-locale client needs: a catalog of translated
// messages with plural selection, and a negotiator that picks a locale from an
// `Accept-Language` header. Formatting reads the active locale so numbers,
// dates and money follow the sign-in language as well as the currency.

export type PluralCategory = "zero" | "one" | "two" | "few" | "many" | "other";

/** A message, or its plural forms keyed by CLDR category. */
export type Message = string | Partial<Record<PluralCategory, string>>;

/** One locale's messages, keyed by a dotted key like `cart.empty`. */
export type Messages = Record<string, Message>;

export interface I18nOptions {
  /** The active locale. */
  locale: string;
  /** The locale to fall back to when a key is missing. Defaults to `locale`. */
  fallback?: string;
  /** The active locale's catalog. */
  catalog?: Messages;
  /** Catalogs for other locales, keyed by locale. */
  catalogs?: Record<string, Messages>;
}

const INTERPOLATE = /\{(\w+)\}/g;

export class I18n {
  #locale: string;
  #fallback: string;
  #catalogs = new Map<string, Messages>();
  #plural: Record<string, Intl.PluralRules> = {};

  constructor(options: I18nOptions) {
    this.#locale = normalise(options.locale);
    this.#fallback = normalise(options.fallback ?? options.locale);
    if (options.catalog !== undefined) this.#catalogs.set(this.#locale, options.catalog);
    for (const [locale, catalog] of Object.entries(options.catalogs ?? {})) {
      this.#catalogs.set(normalise(locale), catalog);
    }
  }

  get locale(): string {
    return this.#locale;
  }

  set locale(locale: string) {
    this.#locale = normalise(locale);
  }

  /** Register or replace a locale's catalog. */
  add(locale: string, catalog: Messages): void {
    this.#catalogs.set(normalise(locale), catalog);
  }

  /** True when the key exists in the active locale or the fallback. */
  has(key: string): boolean {
    return this.lookup(key) !== undefined;
  }

  /** Translate a key, interpolating `{name}` placeholders. */
  t(key: string, params: Record<string, string | number> = {}): string {
    const message = this.lookup(key);
    if (message === undefined) return key;
    return typeof message === "string" ? interpolate(message, params) : interpolate(message.other ?? key, params);
  }

  /** Translate a plural key, selecting the form with `Intl.PluralRules`. */
  p(key: string, count: number, params: Record<string, string | number> = {}): string {
    const message = this.lookup(key);
    if (message === undefined || typeof message === "string") {
      return this.t(key, { ...params, count });
    }
    const category = this.pluralRules().select(count);
    const form = message[category] ?? message.other ?? key;
    return interpolate(form, { ...params, count });
  }

  number(value: number, options: Intl.NumberFormatOptions = {}): string {
    return new Intl.NumberFormat(this.#locale, options).format(value);
  }

  money(amount: number, currency: string): string {
    return new Intl.NumberFormat(this.#locale, { style: "currency", currency }).format(amount);
  }

  date(value: number | Date, options: Intl.DateTimeFormatOptions = {}): string {
    return new Intl.DateTimeFormat(this.#locale, options).format(value);
  }

  /** Join items with the locale's list separator. */
  list(items: readonly string[]): string {
    return new Intl.ListFormat(this.#locale).format(items);
  }

  private lookup(key: string): Message | undefined {
    return this.#catalogs.get(this.#locale)?.[key] ?? this.#catalogs.get(this.#fallback)?.[key];
  }

  private pluralRules(): Intl.PluralRules {
    return (this.#plural[this.#locale] ??= new Intl.PluralRules(this.#locale));
  }

  /**
   * Pick the best available locale for an `Accept-Language` header, honouring
   * quality values and falling back when nothing matches. The return value is
   * the caller's own spelling of the chosen entry, so it can be fed back to
   * `available` or shown as a language tag.
   */
  static negotiate(acceptLanguage: string, available: readonly string[], fallback: string): string {
    const ranked = acceptLanguage
      .split(",")
      .map((part) => {
        const [tagPart, ...parameters] = part.trim().split(";");
        const qualityParameter = parameters.find((parameter) =>
          parameter.trim().toLowerCase().startsWith("q="),
        );
        const quality =
          qualityParameter === undefined ? 1 : Number(qualityParameter.split("=")[1]);
        return {
          tag: normalise(tagPart ?? ""),
          quality: Number.isFinite(quality) ? quality : 0,
        };
      })
      // `q=0` means "not acceptable", and an empty tag carries no preference.
      .filter((entry) => entry.tag !== "" && entry.quality > 0)
      .sort((a, b) => b.quality - a.quality);

    for (const { tag } of ranked) {
      // `*` accepts any language; the application's default is the answer.
      if (tag === "*") return fallback;
      const exact = available.find((candidate) => normalise(candidate) === tag);
      if (exact !== undefined) return exact;
      const base = tag.split("-")[0]!;
      const prefix = available.find((candidate) => {
        const locale = normalise(candidate);
        return locale === base || locale.startsWith(`${base}-`);
      });
      if (prefix !== undefined) return prefix;
    }
    return fallback;
  }
}

function normalise(locale: string): string {
  return locale.trim().toLowerCase();
}

function interpolate(message: string, params: Record<string, string | number>): string {
  return message.replaceAll(INTERPOLATE, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/** Create an `I18n` for a locale with a catalog. */
export function createI18n(options: I18nOptions): I18n {
  return new I18n(options);
}
