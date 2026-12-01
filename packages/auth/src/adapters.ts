// Production adapters for `@kerpa/auth`.
//
// better-auth ships its own adapters (memory, drizzle, kysely, prisma, mongodb).
// Kerpa re-exports the common ones and adds a convenience factory for
// Cloudflare D1, which is the default database on workerd.

import { createRequire } from "node:module";

import { memoryAdapter } from "better-auth/adapters/memory";

export { memoryAdapter } from "better-auth/adapters/memory";
export { drizzleAdapter } from "better-auth/adapters/drizzle";

const require = createRequire(import.meta.url);

/**
 * Build a better-auth adapter for a Cloudflare D1 binding.
 *
 * Uses drizzle-orm under the hood, so the consuming project must install
 * `drizzle-orm`. The schema is better-auth's own (user, session, account,
 * verification), created by better-auth's migrator or by `kerpa db migrate`
 * against the better-auth migration SQL.
 */
export function d1Adapter(binding: unknown, provider: "sqlite" = "sqlite") {
  let drizzle: (db: unknown) => unknown;
  let drizzleAdapter: (db: unknown, opts: { provider: string }) => unknown;
  try {
    drizzle = require("drizzle-orm/d1").drizzle;
    drizzleAdapter = require("better-auth/adapters/drizzle").drizzleAdapter;
  } catch (error) {
    throw new Error(
      "d1Adapter requires `drizzle-orm`. Install it in your project: pnpm add drizzle-orm",
      { cause: error },
    );
  }
  const db = drizzle(binding);
  return drizzleAdapter(db, { provider });
}
