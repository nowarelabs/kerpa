// Browser entry for the POS shell. It defines the app element; workerd embeds
// the bundle as a text module served from `client.js`.

import { BaseElement } from "@kerpa/core";

import { KerpaJobs } from "./lib/kerpa-jobs.element.ts";

BaseElement.define(KerpaJobs);
