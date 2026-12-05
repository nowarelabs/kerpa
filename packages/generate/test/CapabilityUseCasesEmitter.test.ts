import { describe, expect, it } from "vite-plus/test";

import type { Schema } from "@kerpa/schema";

import { ApiEmitter } from "../src/ApiEmitter.js";
import { CapabilityRpcEmitter } from "../src/CapabilityRpcEmitter.js";
import { CapabilityUseCasesEmitter } from "../src/CapabilityUseCasesEmitter.js";
import { ConfigResolver } from "../src/ConfigResolver.js";
import type { CapabilityDescriptor } from "../src/types.js";

const schema: Schema = { tables: [], fingerprint: "test" };

const capabilities: CapabilityDescriptor[] = [
  {
    name: "SaleCreate",
    getter: "saleCreate",
    module: "src/domains/capabilities/sale_create.ts",
    methods: [
      {
        method: "create",
        operation: "createSale",
        args: ["input"],
        runtime: true,
        resultType: { module: "src/domains/capabilities/sale_create.ts", name: "SaleCreateResult" },
      },
    ],
  },
];

const runtime = { module: "src/runtime.ts", name: "CapabilityRuntime" };

describe("created-once capability use cases", () => {
  it("writes one editable file per capability that forwards to the domain operation", () => {
    const config = ConfigResolver.resolve({ schema, capabilities, capabilityRuntime: runtime });
    const files = new CapabilityUseCasesEmitter(config).emit();

    expect(files.map((file) => file.path)).toEqual([
      "src/use_cases/capabilities/sale_create.ts",
    ]);
    expect(files[0]?.mode).toBe("create");

    const content = files[0]?.content ?? "";
    expect(content).toContain("Created once.");
    expect(content).toContain("export class SaleCreateUseCase extends UseCase");
    expect(content).toContain("constructor(db: Database, runtime: CapabilityRuntime)");
    expect(content).toContain(
      'import { createSale } from "../../domains/capabilities/sale_create.ts";',
    );
    expect(content).toContain(
      'export type { SaleCreateResult } from "../../domains/capabilities/sale_create.ts";',
    );
    expect(content).toContain(
      "return this.run(() => createSale(this.db, input, this.#runtime));",
    );
  });

  it("makes the generated RPC adapter depend on the use case file, not on domains", () => {
    const config = ConfigResolver.resolve({ schema, capabilities, capabilityRuntime: runtime });
    const [file] = new CapabilityRpcEmitter(config).emit();
    const content = file?.content ?? "";

    expect(content).toContain(
      'import { SaleCreateUseCase } from "../use_cases/capabilities/sale_create.ts";',
    );
    expect(content).toContain(
      'import type { SaleCreateResult } from "../use_cases/capabilities/sale_create.ts";',
    );
    expect(content).not.toContain("domains/capabilities");
    expect(content).toContain("new SaleCreateUseCase(db, runtime)");
  });

  it("exposes the generated adapter from the API facade", () => {
    const config = ConfigResolver.resolve({ schema, capabilities, capabilityRuntime: runtime });
    const [file] = new ApiEmitter(config, []).emit();
    const content = file?.content ?? "";

    expect(content).toContain('import { SaleCreateRpc } from "./rpcs/capabilities.generated.ts";');
    expect(content).toContain("new SaleCreateRpc(db, runtime)");
    expect(content).toContain("get saleCreate(): SaleCreateRpc");
  });
});
