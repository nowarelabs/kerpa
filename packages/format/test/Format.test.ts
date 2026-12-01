import { expect, test } from "vite-plus/test";

import {
  currency,
  dateValue,
  dayLabel,
  esc,
  fromMinor,
  initials,
  money,
  parseDay,
  pct,
  plural,
  round2,
  setCurrency,
  startOfDay,
  toMinor,
} from "../src/index.ts";

test("rounds and converts money", () => {
  expect(round2(1.234)).toBe(1.23);
  expect(round2(1.236)).toBe(1.24);
  expect(toMinor(12.34)).toBe(1234);
  expect(fromMinor(1234)).toBe(12.34);
  expect(pct(0.125)).toBe("13%");
});

test("formats in the selected currency", () => {
  setCurrency("USD");
  expect(money(1250)).toContain("1,250.00");

  setCurrency("kes");
  expect(currency.code).toBe("KES");
  expect(money(1250)).toContain("1,250.00");
  setCurrency("USD");
});

test("formats dates and relative time", () => {
  const day = new Date(2024, 0, 5, 15, 30);
  expect(dateValue(day.getTime())).toBe("2024-01-05");
  expect(parseDay("2024-01-05")).toBe(startOfDay(day));
  expect(dayLabel(Date.now())).toBe("Today");
});

test("formats short text and escapes HTML", () => {
  expect(initials("Amina Wanjiku")).toBe("AW");
  expect(plural(1, "item")).toBe("1 item");
  expect(plural(2, "item")).toBe("2 items");
  expect(esc(`<a href="x">&'`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;");
});
