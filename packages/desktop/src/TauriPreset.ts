// Pure Tauri v2 preset generator for Kerpa desktop shells.

export interface DesktopConfig {
  /** Human-readable application name (e.g. "Acme App"). */
  productName: string;
  /** Crate / binary package name (e.g. "acme-desktop"). */
  packageName?: string;
  /** Semantic version. Defaults to `0.1.0`. */
  version?: string;
  /** Reverse-DNS application identifier (e.g. "dev.acme.app"). */
  identifier: string;
  /** URL loaded by the desktop webview in dev mode. Defaults to `http://127.0.0.1:3000`. */
  devUrl?: string;
  /** URL loaded by the main window. Omit to use the bundled `frontendDist` in production. */
  windowUrl?: string;
  /** Path to `frontendDist` relative to `src-tauri/`. Defaults to `../dist`. */
  frontendDist?: string;
  /** Window dimensions. */
  width?: number;
  height?: number;
  minWidth?: number;
  minHeight?: number;
  /** Optional Content-Security-Policy string (`null` disables CSP). */
  csp?: string | null;
  /** Packaging bundle targets (`"all"`, `["dmg"]`, etc.). Defaults to `"all"`. */
  targets?: string | string[];
  /** Activate Tauri bundler in `tauri.conf.json`. Defaults to `true`. */
  bundleActive?: boolean;
  /** Optional icon paths relative to `src-tauri/`. */
  icons?: string[];
  /** Subdirectory holding the Tauri project. Defaults to `src-tauri`. */
  tauriDir?: string;
}

export interface GeneratedDesktopFile {
  path: string;
  content: string;
}

export class TauriPreset {
  static tauriConf(config: DesktopConfig): string {
    const devUrl = config.devUrl ?? "http://127.0.0.1:3000";

    const conf = {
      $schema: "https://schema.tauri.app/config/2",
      productName: config.productName,
      version: config.version ?? "0.1.0",
      identifier: config.identifier,
      build: {
        devUrl,
        frontendDist: config.frontendDist ?? "../dist",
      },
      app: {
        windows: [
          {
            title: config.productName,
            ...(config.windowUrl === undefined ? {} : { url: config.windowUrl }),
            width: config.width ?? 1280,
            height: config.height ?? 800,
            minWidth: config.minWidth ?? 900,
            minHeight: config.minHeight ?? 600,
          },
        ],
        security: {
          csp: config.csp === undefined ? null : config.csp,
        },
      },
      bundle: {
        active: config.bundleActive ?? true,
        targets: config.targets ?? "all",
        icon: config.icons ?? [],
      },
    };

    return `${JSON.stringify(conf, null, 2)}\n`;
  }

  static cargoToml(config: DesktopConfig): string {
    const pkgName = config.packageName ?? defaultPackageName(config.productName);
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(pkgName)) {
      throw new Error(
        `Invalid desktop packageName ${JSON.stringify(pkgName)}. Use letters, numbers, underscores, or hyphens and start with a letter.`,
      );
    }

    return [
      "[package]",
      `name = ${JSON.stringify(pkgName || "kerpa-desktop")}`,
      `version = ${JSON.stringify(config.version ?? "0.1.0")}`,
      'edition = "2021"',
      "",
      "[build-dependencies]",
      'tauri-build = { version = "2", features = [] }',
      "",
      "[dependencies]",
      'tauri = { version = "2", features = [] }',
      "",
    ].join("\n");
  }

  static buildRs(): string {
    return "fn main() {\n    tauri_build::build()\n}\n";
  }

  static mainRs(config: DesktopConfig): string {
    return [
      "fn main() {",
      "    tauri::Builder::default()",
      "        .run(tauri::generate_context!())",
      `        .expect(${JSON.stringify(`failed to start ${config.productName}`)});`,
      "}",
      "",
    ].join("\n");
  }

  static fallbackHtml(config: DesktopConfig): string {
    return [
      "<!doctype html>",
      '<html lang="en">',
      "  <head>",
      '    <meta charset="utf-8" />',
      `    <title>${escapeHtml(config.productName)}</title>`,
      "  </head>",
      `  <body><p>${escapeHtml(config.productName)} desktop shell</p></body>`,
      "</html>",
      "",
    ].join("\n");
  }

  static files(config: DesktopConfig): GeneratedDesktopFile[] {
    const dir = config.tauriDir ?? "src-tauri";
    return [
      { path: `${dir}/tauri.conf.json`, content: TauriPreset.tauriConf(config) },
      { path: `${dir}/Cargo.toml`, content: TauriPreset.cargoToml(config) },
      { path: `${dir}/build.rs`, content: TauriPreset.buildRs() },
      { path: `${dir}/src/main.rs`, content: TauriPreset.mainRs(config) },
      { path: "dist/index.html", content: TauriPreset.fallbackHtml(config) },
    ];
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function defaultPackageName(productName: string): string {
  const normalized = productName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return /^[a-z]/.test(normalized)
    ? normalized || "kerpa-desktop"
    : `kerpa-${normalized || "desktop"}`;
}
