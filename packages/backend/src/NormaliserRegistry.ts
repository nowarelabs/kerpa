// Tag -> implementation.
//
// A generated table names a tag such as `phone` or `sku`; the application
// registers the implementation. `builtIn` carries the four rules every project
// gets, and `extend()` layers an application's own rules over a registry.

import { Normalisers } from "./Normalisers.js";

export type Normaliser = (value: unknown) => unknown;

export class NormaliserRegistry {
  static readonly builtIn = new NormaliserRegistry({
    text: Normalisers.text,
    email: Normalisers.email,
    sku: Normalisers.sku,
    phone: Normalisers.phone,
  });

  private readonly rules: Map<string, Normaliser>;

  constructor(entries: Record<string, Normaliser> = {}) {
    this.rules = new Map(Object.entries(entries));
  }

  has(tag: string): boolean {
    return this.rules.has(tag);
  }

  get(tag: string): Normaliser | undefined {
    return this.rules.get(tag);
  }

  /** Applies a tag. An undefined or unregistered tag returns the value unchanged. */
  apply(tag: string | undefined, value: unknown): unknown {
    if (tag === undefined) return value;
    const rule = this.rules.get(tag);
    return rule ? rule(value) : value;
  }

  tags(): string[] {
    return [...this.rules.keys()].sort();
  }

  /** A new registry with `entries` merged over this one. */
  extend(entries: Record<string, Normaliser>): NormaliserRegistry {
    return new NormaliserRegistry({
      ...Object.fromEntries(this.rules),
      ...entries,
    });
  }
}
