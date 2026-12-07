// @kerpa/format
//
// Display formatting shared by every Kerpa client: currency, numbers, dates,
// text and the few HTML fragments a template patch inserts.
//
// Formatting is a pure function of a value and a display setting. Nothing here
// reads application state except the process-wide `Currency` instance, which
// the application sets after sign-in.

import { Currency } from "./Currency.js";

export { Currency } from "./Currency.js";
export {
  I18n,
  createI18n,
  type I18nOptions,
  type Message,
  type Messages,
  type PluralCategory,
} from "./Catalog.js";
export { round2, toMinor, fromMinor, pct } from "./Numbers.js";
export {
  DAY,
  startOfDay,
  fmtTime,
  fmtDate,
  dayLabel,
  hourLabel,
  parseDay,
  dateValue,
  relative,
} from "./Dates.js";
export { plural, initials } from "./Text.js";
export { esc, stat } from "./Html.js";

/** The display currency for this client. */
export const currency = new Currency();

/** Change the display currency, for example after sign-in. */
export const setCurrency = (code: string): void => currency.set(code);

/** Format an amount in the display currency. */
export const money = (amount: number): string => currency.format(amount);
