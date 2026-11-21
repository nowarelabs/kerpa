// Type-level gate for the counter walkthrough. This file is never executed.

import { CounterIncrement, KerpaCounter } from "./kerpa-counter.element.js";
import { KerpaCounterTemplate } from "./kerpa-counter.template.js";
import type { KerpaCounterData, KerpaCounterRefs } from "./kerpa-counter.template.html";

const data: KerpaCounterData = { label: "Count: 0" };
const refs: KerpaCounterRefs = {
  label: document.createElement("span"),
  inc: document.createElement("button"),
};

const counter = new KerpaCounter();

counter.patch(data);
counter.emit(new CounterIncrement({ step: 1 }));
counter.count satisfies number;
counter.step satisfies number;
counter.refs.inc satisfies HTMLButtonElement;
refs.inc satisfies HTMLButtonElement;
refs.label satisfies HTMLSpanElement;

// The generated ref keeps the tag's DOM interface.
// @ts-expect-error inc is a button, not a select
refs.inc satisfies HTMLSelectElement;

new KerpaCounterTemplate();
