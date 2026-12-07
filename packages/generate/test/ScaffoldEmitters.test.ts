import { describe, expect, it } from "vite-plus/test";

import type { Schema } from "@kerpa/schema";

import { ConfigResolver } from "../src/ConfigResolver.js";
import { I18nEmitter } from "../src/I18nEmitter.js";
import { OpsScreenEmitter } from "../src/OpsScreenEmitter.js";
import { PwaEmitter } from "../src/PwaEmitter.js";

const schema: Schema = { tables: [], fingerprint: "deadbeef" };

const config = ConfigResolver.resolve({
  schema,
  opsScreens: { screens: ["migrations", "errors"], basePath: "/admin" },
  pwa: { name: "Mocho", shortName: "Mocho", cacheName: "mocho" },
  i18n: { locales: ["en", "fr-CA"], fallback: "en" },
});

const bare = ConfigResolver.resolve({ schema });

describe("OpsScreenEmitter", () => {
  it("writes one template, template class and element per configured screen", () => {
    const files = new OpsScreenEmitter(config).emit();

    expect(files.map((file) => file.path).sort()).toEqual([
      "src/screens/ops/ops_errors.element.ts",
      "src/screens/ops/ops_errors.template.html",
      "src/screens/ops/ops_errors.template.ts",
      "src/screens/ops/ops_migrations.element.ts",
      "src/screens/ops/ops_migrations.template.html",
      "src/screens/ops/ops_migrations.template.ts",
    ]);
    expect(files.every((file) => file.mode === "create")).toBe(true);
  });

  it("matches the template id to the filename the content mapper checks", () => {
    const template = new OpsScreenEmitter(config)
      .emit()
      .find((file) => file.path.endsWith("ops_migrations.template.html"))!.content;

    expect(template).toContain('<template id="ops_migrations">');
  });

  it("names the class after the screen and routes it under the base path", () => {
    const element = new OpsScreenEmitter(config)
      .emit()
      .find((file) => file.path.endsWith("ops_migrations.element.ts"))!.content;

    expect(element).toContain("export class OpsMigrationsScreen extends BaseElement");
    expect(element).toContain("static tag = \"ops-migrations\"");
    expect(element).toContain('static readonly path = "/admin/migrations"');
  });

  it("emits nothing when ops screens are not configured", () => {
    expect(new OpsScreenEmitter(bare).emit()).toEqual([]);
  });
});

describe("PwaEmitter", () => {
  it("writes a manifest and a service worker, created once", () => {
    const files = new PwaEmitter(config).emit();

    expect(files.map((file) => file.path).sort()).toEqual([
      "public/manifest.webmanifest",
      "src/sw.ts",
    ]);
    expect(files.every((file) => file.mode === "create")).toBe(true);
  });

  it("carries the app name into the manifest", () => {
    const manifest = new PwaEmitter(config)
      .emit()
      .find((file) => file.path.endsWith("manifest.webmanifest"))!.content;

    const parsed = JSON.parse(manifest) as { name: string; short_name: string; display: string };
    expect(parsed.name).toBe("Mocho");
    expect(parsed.short_name).toBe("Mocho");
    expect(parsed.display).toBe("standalone");
  });

  it("keys the cache on the schema fingerprint and never caches the API", () => {
    const worker = new PwaEmitter(config)
      .emit()
      .find((file) => file.path.endsWith("sw.ts"))!.content;

    expect(worker).toContain('const CACHE = "mocho-deadbeef"');
    expect(worker).toContain('url.pathname.startsWith("/api")');
  });

  it("emits nothing when offline support is not configured", () => {
    expect(new PwaEmitter(bare).emit()).toEqual([]);
  });
});

describe("I18nEmitter", () => {
  it("writes one catalog per locale plus a bootstrap", () => {
    const files = new I18nEmitter(config).emit();

    expect(files.map((file) => file.path).sort()).toEqual([
      "src/i18n/en.ts",
      "src/i18n/fr_CA.ts",
      "src/i18n/index.ts",
    ]);
    expect(files.every((file) => file.mode === "create")).toBe(true);
  });

  it("starts each catalog empty and typed as Messages", () => {
    const en = new I18nEmitter(config)
      .emit()
      .find((file) => file.path.endsWith("en.ts"))!.content;

    expect(en).toContain('import type { Messages } from "@kerpa/format";');
    expect(en).toContain("export const en: Messages = {");
  });

  it("wires the catalogs into an I18n instance with the configured fallback", () => {
    const bootstrap = new I18nEmitter(config)
      .emit()
      .find((file) => file.path.endsWith("index.ts"))!.content;

    expect(bootstrap).toContain('import { I18n } from "@kerpa/format";');
    expect(bootstrap).toContain('locale: "en"');
    expect(bootstrap).toContain('fallback: "en"');
    expect(bootstrap).toContain('"fr-CA": frCA,');
  });

  it("emits nothing when no locales are configured", () => {
    expect(new I18nEmitter(bare).emit()).toEqual([]);
  });
});
