// A typed helper for the capability manifest.
//
// A capability descriptor repeats method names, argument names, result types
// and runtime flags. `defineCapability` keeps that shape but lets the caller
// name its domain module as a type argument, so a method whose `operation` is
// not exported by that module fails to compile instead of failing silently at
// generation time. Nothing here runs at generation time; the descriptor it
// returns is exactly the plain object `CapabilityDescriptor` describes.

import type {
  CapabilityDescriptor,
  CapabilityMethod,
  CapabilityTypeRef,
} from "./types.js";

/**
 * The structural result every domain operation returns. `@kerpa/backend`
 * defines the real `Result`; re-declaring the shape keeps `@kerpa/generate`
 * free of a backend dependency at the type level.
 */
export interface CapabilityResult<T> {
  ok: boolean;
  value?: T;
  problem?: unknown;
}

/** The export surface `defineCapability` checks a domain module against. */
export type CapabilityModule = Record<string, (...args: any[]) => Promise<CapabilityResult<unknown>>>;

/** One method whose `operation` must be a key of the named domain module. */
export interface CapabilityMethodSpec<Ops> {
  /** Method name the RPC and use case expose, e.g. `decide`. */
  method: string;
  /** Exported domain function; checked against `keyof Ops`. */
  operation: Extract<keyof Ops, string>;
  /** Parameter names. Defaults to a single `input`. */
  args?: string[];
  /** Pass the configured capability runtime as the final argument. */
  runtime?: boolean;
  /** The data inside the operation's `Result<T>`. */
  resultType: CapabilityTypeRef;
}

/** A capability whose methods are checked against `Ops`. */
export interface CapabilitySpec<Ops> {
  /** PascalCase base name, `SaleCreate` -> `SaleCreateUseCase` / `SaleCreateRpc`. */
  name: string;
  /** The `GeneratedApi` getter. Defaults to camelCase `name`. */
  getter?: string;
  /** Project-relative module exporting the operations. */
  module: string;
  methods: Array<CapabilityMethodSpec<Ops>>;
}

/**
 * Declare one capability against its domain module.
 *
 * ```ts
 * import { defineCapability } from "@kerpa/generate";
 *
 * export const saleCreate = defineCapability<typeof import("./sale_create.ts")>({
 *   name: "SaleCreate",
 *   module: "src/domains/capabilities/sale_create.ts",
 *   methods: [
 *     {
 *       method: "create",
 *       operation: "createSale", // must be exported by sale_create.ts
 *       runtime: true,
 *       resultType: {
 *         module: "src/domains/capabilities/sale_create.ts",
 *         name: "SaleCreateResult",
 *       },
 *     },
 *   ],
 * });
 * ```
 */
export function defineCapability<Ops extends CapabilityModule = CapabilityModule>(
  spec: CapabilitySpec<Ops>,
): CapabilityDescriptor {
  assertUniqueMethods(spec.name, spec.methods);
  return spec as CapabilityDescriptor;
}

/** Declare several capabilities with one shared module type. */
export function defineCapabilities<Ops extends CapabilityModule = CapabilityModule>(
  specs: Array<CapabilitySpec<Ops>>,
): CapabilityDescriptor[] {
  return specs.map((spec) => defineCapability(spec));
}

function assertUniqueMethods(name: string, methods: Array<CapabilityMethod>): void {
  const seen = new Set<string>();
  for (const method of methods) {
    if (seen.has(method.method)) {
      throw new Error(`defineCapability(${name}) declares method "${method.method}" twice.`);
    }
    seen.add(method.method);
  }
}
