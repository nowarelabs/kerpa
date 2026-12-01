// Number helpers shared by the client and the till.

/** Round a decimal currency amount to two places. */
export const round2 = (value: number): number => Math.round(value * 100) / 100;

/** Convert decimal currency units to integer minor units. */
export const toMinor = (value: number): number => Math.round(value * 100);

/** Convert integer minor units back to decimal currency units. */
export const fromMinor = (value: number): number => value / 100;

/** Format a ratio as a whole percentage. */
export const pct = (value: number): string => `${(value * 100).toFixed(0)}%`;
