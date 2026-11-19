import type { FileDiagnostic } from "./index.js";

export interface HtmlTemplatesOptions {
  /** Project root for relative paths. Defaults to the Vite working directory. */
  root?: string;
  /** Directory scanned recursively for `*.template.html`. Defaults to `src`. */
  templatesDir?: string;
  /**
   * Page used when a template has no nearest `index.html` ancestor and no
   * `data-page` attribute. Defaults to `src/index.html`.
   */
  page?: string;
  /** Write processed pages into the build output. Defaults to `true`. */
  emitHtml?: boolean;
}

/**
 * The object Vite consumes from `plugin()`.
 *
 * Hook parameters stay `any` so this package needs no `vite` dependency; the
 * shape mirrors Vite's `Plugin`, which the caller's `plugins` array requires.
 */
export interface TemplateVitePlugin {
  name: string;
  enforce: "pre" | "post";
  config(config: any): any;
  configResolved(config: any): void;
  configureServer(server: any): void;
  buildStart(): void;
  handleHotUpdate(context: any): void;
  load(id: string): any;
  resolveId(source: string, importer: string | undefined): any;
  transformIndexHtml(html: string, context: any): string;
  writeBundle(options: any): void;
}

/** Abstract adapter from Vite's hook contract to `on*` methods. */
export declare class BasePlugin {
  readonly name: string;
  readonly enforce: "pre" | "post";
  plugin(): TemplateVitePlugin;
  onConfig(config: any): unknown;
  onConfigResolved(config: any): void;
  onConfigureServer(server: any): void;
  onBuildStart(): void;
  onHandleHotUpdate(context: any): void;
  onLoad(id: string): unknown;
  onResolveId(source: string, importer: string | undefined): unknown;
  onTransformIndexHtml(html: string, context: any): string;
  onWriteBundle(options: any): void;
}

export declare class TemplatePlugin extends BasePlugin {
  constructor(options?: HtmlTemplatesOptions);
  /** Re-read the template set from disk. */
  refresh(): import("./index.js").Pages;
  /** Validate every discovered template; throws on any diagnostic. */
  check(): FileDiagnostic[];
}

/** Create the Kerpa `.template.html` Vite plugin. */
export declare function htmlTemplates(options?: HtmlTemplatesOptions): TemplateVitePlugin;

/** Insert markup before `</body>` at the indentation of its siblings. */
export declare function inject(html: string, markupFor: (indent: string) => string): string;

/** One diagnostic per line, with a relative file and a 1-based position. */
export declare function formatDiagnostics(diagnostics: FileDiagnostic[], root?: string): string;
