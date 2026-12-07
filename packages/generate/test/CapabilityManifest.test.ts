import { describe, expect, it } from "vite-plus/test";

import { defineCapabilities, defineCapability } from "../src/DefineCapability.js";
import type { CapabilityDescriptor } from "../src/types.js";

const saleCreate: CapabilityDescriptor = {
  name: "SaleCreate",
  module: "src/domains/capabilities/sale_create.ts",
  methods: [
    {
      method: "create",
      operation: "createSale",
      runtime: true,
      resultType: { module: "src/domains/capabilities/sale_create.ts", name: "SaleCreateResult" },
    },
  ],
};

const saleDelete: CapabilityDescriptor = {
  name: "SaleDelete",
  module: "src/domains/capabilities/sale_delete.ts",
  methods: [
    {
      method: "remove",
      operation: "deleteSale",
      resultType: { module: "src/domains/capabilities/sale_delete.ts", name: "SaleDeleteResult" },
    },
  ],
};

describe("defineCapability", () => {
  it("returns the descriptor unchanged", () => {
    const result = defineCapability(saleCreate);

    expect(result).toBe(saleCreate);
    expect(result.name).toBe("SaleCreate");
    expect(result.methods[0]!.operation).toBe("createSale");
  });

  it("rejects a capability that declares the same method twice", () => {
    expect(() =>
      defineCapability({ ...saleCreate, methods: [saleCreate.methods[0]!, saleCreate.methods[0]!] }),
    ).toThrow(/declares method "create" twice/);
  });
});

describe("defineCapabilities", () => {
  it("maps each spec through defineCapability", () => {
    const result = defineCapabilities([saleCreate, saleDelete]);

    expect(result).toEqual([saleCreate, saleDelete]);
    expect(result).toHaveLength(2);
  });

  it("surfaces a duplicate method while mapping", () => {
    expect(() =>
      defineCapabilities([{ ...saleDelete, methods: [saleDelete.methods[0]!, saleDelete.methods[0]!] }]),
    ).toThrow(/declares method "remove" twice/);
  });
});
