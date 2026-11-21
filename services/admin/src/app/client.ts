// Browser entry for the POS shell. It defines the app element; workerd embeds
// the bundle as a text module served from `client.js`.

import { BaseElement } from "@kerpa/core";

import { KerpaAdmin } from "./lib/kerpa-admin.element.ts";

BaseElement.define(KerpaAdmin);
