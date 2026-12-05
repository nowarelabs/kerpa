// Shared naming for generated capability use cases and RPC adapters.
//
// A capability is a manifest entry: it names the operation modules that own
// the policy/SQL, the method the transport exposes, and the result type. The
// use-case and RPC emitters must agree on class, import and method names, so
// the derivation lives here once.

import { Naming } from "./Naming.js";
import { GenerateError } from "./GenerateError.js";
import type { CapabilityDescriptor, CapabilityMethod } from "./types.js";

export interface CapabilityEntry {
  descriptor: CapabilityDescriptor;
  /** `Authentication` -> `AuthenticationUseCase` / `AuthenticationRpc`. */
  prefix: string;
  useCaseClass: string;
  rpcClass: string;
  /** The `GeneratedApi` getter. */
  getter: string;
  /** True when at least one method consumes the project runtime. */
  usesRuntime: boolean;
  methods: CapabilityMethodEntry[];
}

export interface CapabilityMethodEntry {
  descriptor: CapabilityMethod;
  /** Caller-facing parameters, defaulting to `input`. */
  args: readonly string[];
}

export function capabilityEntries(
  capabilities: readonly CapabilityDescriptor[],
): CapabilityEntry[] {
  const getters = new Map<string, string>();

  return capabilities.map((descriptor) => {
    const prefix = Naming.pascal(descriptor.name);
    const getter = descriptor.getter ?? Naming.camel(descriptor.name);
    const previous = getters.get(getter);
    if (previous !== undefined) {
      throw new GenerateError(
        "CAPABILITY_NAME_COLLISION",
        `Capabilities ${previous} and ${descriptor.name} both produce the API getter "${getter}".`,
      );
    }
    getters.set(getter, descriptor.name);

    const methods = descriptor.methods.map((method) => {
      // An explicit empty list means a no-argument method; leaving `args` out
      // defaults to the conventional single `input` object.
      const args = method.args ?? ["input"];
      return { descriptor: method, args };
    });

    return {
      descriptor,
      prefix,
      useCaseClass: `${prefix}UseCase`,
      rpcClass: `${prefix}Rpc`,
      getter,
      usesRuntime: methods.some((method) => method.descriptor.runtime === true),
      methods,
    };
  });
}
