// A memoized projection over one normalized table.
//
// `BaseSelector` already implements subscription, identity caching and
// disconnect. This class only contributes the projection, so a store selector
// behaves exactly like any other Kerpa selector.

import { BaseSelector } from "@kerpa/core";

import type { EntityView } from "./EntityView.js";

export class EntitySelector<T, R> extends BaseSelector<readonly T[], R> {
  readonly #project: (rows: readonly T[]) => R;

  constructor(view: EntityView<T>, project: (rows: readonly T[]) => R) {
    super(view);
    this.#project = project;
  }

  protected select(rows: readonly T[]): R {
    return this.#project(rows);
  }
}
