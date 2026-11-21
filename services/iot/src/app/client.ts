// Browser entry for the POS shell. It defines the app element; workerd embeds
// the bundle as a text module served from `client.js`.

import { BaseElement } from "@kerpa/core";

import { KerpaIot } from "./lib/kerpa-iot.element.ts";

BaseElement.define(KerpaIot);
