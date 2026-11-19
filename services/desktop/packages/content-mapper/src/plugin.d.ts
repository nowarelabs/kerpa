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

/** Abstract adapter from Vite's hook contract to `on*` methods. */
export declare class BasePlugin {
  readonly name: string;
  readonly enforce: "pre" | "post";
  plugin(): Record<string, unknown>;
  onConfig(config: any): unknown;
  onLoad(id: string): unknown;
  onResolveId(source: string, importer: string | undefined): unknown;
  onTransformIndexHtml(html: string, context: any): string;
  onWriteBundle(options: any): void;
}

export declare class TemplatePlugin extends BasePlugin {
  constructor(options?: HtmlTemplatesOptions);
}

/** Create the Kerpa `.template.html` Vite plugin. */
export declare function htmlTemplates(options?: HtmlTemplatesOptions): Record<string, unknown>;

/** Insert markup before `</body>` at the indentation of its siblings. */
export declare function inject(html: string, markupFor: (indent: string) => string): string;
