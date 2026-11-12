import { BaseStore } from "./base.ts";

/**
 * Concrete client store for the desktop app.
 *
 * All behaviour lives in `BaseStore`; this subclass is the app-wide binding so
 * other services can swap or extend the store without touching the base.
 */
export class Store extends BaseStore {}

/** Application-wide store singleton, read by elements and the router. */
export const store = new Store();

export { BaseStore };
