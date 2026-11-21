// Browser entry for the POS shell. It defines the app element; workerd embeds
// the bundle as a text module served from `client.js`.

import { BaseElement } from "@kerpa/core";

import { KerpaWatch } from "./lib/kerpa-watch.element.ts";

BaseElement.define(KerpaWatch);
