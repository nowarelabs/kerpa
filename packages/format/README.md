# `@kerpa/format`

Display formatting shared by every Kerpa client: currency, numbers, dates,
text and the few HTML fragments a template patch inserts.

Formatting is a pure function of a value and a display setting. Nothing here
reads application state except the process-wide `currency` instance, which the
application sets after sign-in.

```ts
import { money, round2, fmtDate, relative, setCurrency } from "@kerpa/format";

setCurrency("KES");
money(1250); // "KSh 1,250.00"
round2(10.005); // 10.01
fmtDate(Date.now());
relative(Date.now() - 90_000); // "2m ago"
```

## Pieces

| Export                                                                                                  | Purpose                         |
| ------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `Currency`, `currency`, `setCurrency`, `money`                                                          | The one display currency        |
| `round2`, `toMinor`, `fromMinor`, `pct`                                                                 | Decimal ↔ minor-unit arithmetic |
| `DAY`, `startOfDay`, `fmtTime`, `fmtDate`, `dayLabel`, `hourLabel`, `parseDay`, `dateValue`, `relative` | Dates for rows and receipts     |
| `plural`, `initials`                                                                                    | Short text for list rows        |
| `esc`, `stat`                                                                                           | Trusted HTML fragments          |
| `I18n`, `createI18n`, `Messages`, `PluralCategory`                                                       | Catalogs, plurals, negotiation  |

## Catalogs and locale

```ts
import { I18n } from "@kerpa/format";

const i18n = new I18n({
  locale: I18n.negotiate(request.headers.get("accept-language") ?? "", ["en", "sw"], "en"),
  catalogs: {
    en: { "cart.items": { one: "{count} item", other: "{count} items" } },
    sw: { "cart.items": { one: "bidhaa {count}", other: "bidhaa {count}" } },
  },
});

i18n.p("cart.items", 3); // "3 items"
i18n.money(1250, "KES");
i18n.date(Date.now(), { dateStyle: "medium" });
```

`kerpa generate i18n` writes one created-once catalog per configured locale and
a bootstrap instance. Keys fall back to the configured fallback locale, then to
the key itself.

Money is held as decimal currency units in the client and formatted only at the
edge. Switching currency never changes a stored amount.
