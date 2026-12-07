import { describe, expect, it } from "vite-plus/test";

import type { Schema, TableSchema } from "@kerpa/schema";

import { ConfigResolver } from "../src/ConfigResolver.js";
import { DatasetEmitter } from "../src/DatasetEmitter.js";
import { DeploymentEmitter } from "../src/DeploymentEmitter.js";
import { RouterEmitter } from "../src/RouterEmitter.js";
import { ScreenEmitter } from "../src/ScreenEmitter.js";
import { ServiceEmitter } from "../src/ServiceEmitter.js";
import { SyncEmitter } from "../src/SyncEmitter.js";
import { TableEmitter } from "../src/TableEmitter.js";
import { TableShape } from "../src/TableShape.js";
import { TestEmitter } from "../src/TestEmitter.js";
import { ValidationEmitter } from "../src/ValidationEmitter.js";

const table: TableSchema = {
  name: "products",
  columns: [
    {
      name: "id",
      type: "TEXT",
      affinity: "text",
      nullable: false,
      primaryKey: true,
      default: null,
      autoIncrement: false,
      generated: null,
    },
    {
      name: "store_id",
      type: "TEXT",
      affinity: "text",
      nullable: false,
      primaryKey: false,
      default: null,
      autoIncrement: false,
      generated: null,
    },
    {
      name: "name",
      type: "TEXT",
      affinity: "text",
      nullable: false,
      primaryKey: false,
      default: null,
      autoIncrement: false,
      generated: null,
    },
    {
      name: "price",
      type: "INTEGER",
      affinity: "integer",
      nullable: false,
      primaryKey: false,
      default: null,
      autoIncrement: false,
      generated: null,
    },
  ],
  primaryKey: ["id"],
  foreignKeys: [],
  uniques: [],
  indexes: [],
  strict: true,
  withoutRowid: false,
};

const schema: Schema = { tables: [table], fingerprint: "test" };

const config = ConfigResolver.resolve({
  schema,
  scoping: { column: "store_id", required: true },
  validators: { products: { name: { minLength: 1, maxLength: 80 } } },
  datasets: [
    {
      name: "Catalog",
      scopeColumn: "store_id",
      sources: [{ key: "products", table: "products", orderBy: "name" }],
    },
  ],
  sync: { name: "sync" },
  screens: [{ table: "products", title: "Products" }],
  worker: { routes: [{ path: "/healthz", method: "GET" }], closeDatabase: true },
  deployment: { targets: ["cloudflare", "docker"] },
});

describe("production emitters", () => {
  it("derives scoped table metadata and a scoped service", () => {
    const shape = new TableShape(config, table);
    const metadata = new TableEmitter(config, shape).emit()[0]!.content;
    expect(metadata).toContain('scope: "store_id"');

    const create = new ServiceEmitter(config, shape)
      .emit()
      .find((file) => file.path.endsWith("create.service.ts"))!.content;
    expect(create).toContain("planner.insertPlan(table, input, this.scope)");
  });

  it("writes validators with application rules merged into the schema rules", () => {
    const shape = new TableShape(config, table);
    const content = new ValidationEmitter(config, [shape]).emit()[0]!.content;

    expect(content).toContain("export const productsFields: FieldRules");
    expect(content).toContain("export function validateProducts");
    expect(content).toContain('minLength: 1');
    expect(content).toContain('maxLength: 80');
    expect(content).toContain('required: true');
  });

  it("writes a server read model and a client loader", () => {
    const files = new DatasetEmitter(config).emit();
    const server = files.find((file) => file.path.endsWith("catalog.generated.ts"))!.content;
    const client = files.find((file) => file.path.endsWith("catalog.client.ts"))!;

    expect(server).toContain("export const catalogDefinition: DatasetDefinition");
    expect(server).toContain('scopeColumn: "store_id"');
    expect(server).toContain("export interface CatalogDocument");
    expect(client.mode).toBe("create");
    expect(client.content).toContain("new ScopedDataset<CatalogDocument>");
  });

  it("writes the sync cell, schema and migration", () => {
    const files = new SyncEmitter(config).emit();
    expect(files.map((file) => file.path).sort()).toEqual([
      "src/cells/sync.cell.ts",
      "src/db/migrations/sync.generated.sql",
      "src/db/sync.generated.ts",
    ]);
    const cell = files.find((file) => file.path.endsWith("sync.cell.ts"))!.content;
    expect(cell).toContain("export class SyncCell extends SyncCellBase");
    expect(cell).toContain("new SqlOutboxStore(db");
  });

  it("writes a router, a screen and test scaffolds", () => {
    const shape = new TableShape(config, table);
    const router = new RouterEmitter(config, [shape]).emit()[0]!.content;
    expect(router).toContain('"products.create"');
    expect(router).toContain("createPathRouter");

    const screen = new ScreenEmitter(config, shape, { table: "products", title: "Products" });
    expect(screen.emit().map((file) => file.path).sort()).toEqual([
      "src/screens/products_screen.element.ts",
      "src/screens/products_screen.template.html",
      "src/screens/products_screen.template.ts",
    ]);

    const tests = new TestEmitter(
      ConfigResolver.resolve({
        schema,
        scoping: { column: "store_id", required: true },
        tests: { enabled: true },
      }),
      [shape],
    ).emit();
    expect(tests.some((file) => file.path.endsWith("products.test.ts"))).toBe(true);
    expect(tests.some((file) => file.path.endsWith("router.test.ts"))).toBe(true);
  });

  it("writes deployment recipes", () => {
    const files = new DeploymentEmitter(config).emit();
    expect(files.map((file) => file.path)).toContain("deploy/cloudflare.md");
    expect(files.map((file) => file.path)).toContain("deploy/Dockerfile");
  });
});
