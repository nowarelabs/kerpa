// HTML helpers for the small, trusted strings a template patch inserts.

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Escape text before it is placed in an HTML string. */
export const esc = (value: string): string =>
  String(value).replace(/[&<>"']/g, (character) => ESCAPES[character]!);

/** A definition-list row used by the shared stat list. */
export const stat = (label: string, value: string | number, sub = ""): string =>
  `<div class="flex items-baseline justify-between gap-3"><dt class="text-sm text-muted-foreground">${label}</dt><dd class="text-right font-semibold tabular-nums">${value}${
    sub ? `<span class="mt-0.5 block text-xs font-normal text-muted-foreground">${sub}</span>` : ""
  }</dd></div>`;
