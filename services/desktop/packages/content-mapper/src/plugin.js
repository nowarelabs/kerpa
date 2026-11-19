// Vite side of the template format.
//
// `BasePlugin` adapts Vite's hook contract to methods with the same names
// prefixed by `on`. Subclasses implement those; the adapter stays boring and
// the plugin logic stays testable without Vite.
//
// `TemplatePlugin` composes `Pages` (discovery) with `Template` (serialization)
// and adds the one page concern: inserting markup into a page at the right
// indentation.

import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

import { Pages } from "./pages.js";
import { Template, TEMPLATE_EXTENSION } from "./template.js";

const VIRTUAL_PREFIX = "\0kerpa-template:";
const VIRTUAL_SUFFIX = ".js";

/**
 * @typedef {object} HtmlTemplatesOptions
 * @property {string} [root] Project root for relative paths. Defaults to the
 *   Vite working directory.
 * @property {string} [templatesDir] Directory scanned recursively for
 *   `*.template.html`. Defaults to `src`.
 * @property {string} [page] Page used when a template has no nearest
 *   `index.html` ancestor and no `data-page` attribute. Defaults to
 *   `src/index.html`.
 * @property {boolean} [emitHtml] Write the processed pages into the build
 *   output. Defaults to `true`.
 */

export class BasePlugin {
  get name() {
    return "kerpa-template";
  }

  get enforce() {
    return "pre";
  }

  /** The object Vite consumes. Keep hook wiring here, never in subclasses. */
  plugin() {
    return {
      name: this.name,
      enforce: this.enforce,
      config: (config) => this.onConfig(config),
      configResolved: (config) => this.onConfigResolved(config),
      configureServer: (server) => this.onConfigureServer(server),
      buildStart: () => this.onBuildStart(),
      handleHotUpdate: (context) => this.onHandleHotUpdate(context),
      load: (id) => this.onLoad(id),
      resolveId: (source, importer) => this.onResolveId(source, importer),
      transformIndexHtml: (html, context) => this.onTransformIndexHtml(html, context),
      writeBundle: (options) => this.onWriteBundle(options),
    };
  }

  /** @param {any} _config */
  onConfig(_config) {}

  /** @param {any} _config */
  onConfigResolved(_config) {}

  /** @param {any} _server */
  onConfigureServer(_server) {}

  onBuildStart() {}

  /** @param {any} _context */
  onHandleHotUpdate(_context) {}

  /** @param {string} _id */
  onLoad(_id) {
    return null;
  }

  /** @param {string} _source @param {string | undefined} _importer */
  onResolveId(_source, _importer) {
    return null;
  }

  /** @param {string} html @param {any} _context */
  onTransformIndexHtml(html, _context) {
    return html;
  }

  /** @param {any} _options */
  onWriteBundle(_options) {}
}

export class TemplatePlugin extends BasePlugin {
  /** @type {string} */
  #root;
  /** @type {HtmlTemplatesOptions} */
  #options;
  /** @type {Pages} */
  #pages;
  /** @type {boolean} */
  #emitHtml;

  /** @param {HtmlTemplatesOptions} [options] */
  constructor(options = {}) {
    super();
    this.#root = resolve(options.root ?? process.cwd());
    this.#options = options;
    this.#pages = this.#discover();
    this.#emitHtml = options.emitHtml ?? true;
  }

  #discover() {
    return Pages.discover({
      root: this.#root,
      templatesDir: this.#options.templatesDir,
      page: this.#options.page,
    });
  }

  /** Re-read the template set. Dev adds and removes files without a restart. */
  refresh() {
    this.#pages = this.#discover();
    return this.#pages;
  }

  /**
   * The `kerpa check` pass: validate every discovered template and fail loudly.
   * There is no warn-only path and no separate CLI.
   */
  check() {
    const diagnostics = this.refresh().check();
    if (diagnostics.length > 0) {
      throw new Error(formatDiagnostics(diagnostics, this.#root));
    }
    return diagnostics;
  }

  onConfig(config) {
    // Library builds have one entry and ignore HTML inputs.
    if (config.build?.lib || this.#pages.size === 0) return;

    /** @type {Record<string, string>} */
    const input = {};
    for (const page of this.#pages.pagePaths()) {
      input[relative(this.#root, page).replace(/\.html$/, "")] = page;
    }

    return { build: { rollupOptions: { input } } };
  }

  onConfigureServer(server) {
    this.check();

    // A template edit can change a different file's diagnostics (duplicate id,
    // key, cycle), so validate the whole set rather than only the changed file.
    server.watcher.on("all", (event, file) => {
      if (event !== "change" && event !== "add" && event !== "unlink") return;
      if (!file.endsWith(TEMPLATE_EXTENSION) && !file.endsWith(".html")) return;
      try {
        this.check();
      } catch (error) {
        server.config.logger.error(error instanceof Error ? error.message : String(error));
      }
    });
  }

  onBuildStart() {
    this.check();
  }

  onHandleHotUpdate(context) {
    if (!context.file.endsWith(TEMPLATE_EXTENSION) && !context.file.endsWith(".html")) {
      return;
    }

    this.check();
  }

  onLoad(id) {
    if (!id.startsWith(VIRTUAL_PREFIX)) return null;

    const file = id.slice(VIRTUAL_PREFIX.length, -VIRTUAL_SUFFIX.length);
    const { template, diagnostics } = Template.parse(readFileSync(file, "utf8"), {
      fileName: file,
    });
    if (!template) {
      throw new Error(
        formatDiagnostics(
          diagnostics.map((item) => ({ ...item, file })),
          this.#root,
        ),
      );
    }
    return { code: template.browserSource(), map: null };
  }

  onResolveId(source, importer) {
    if (!source.endsWith(TEMPLATE_EXTENSION)) return null;

    const file = source.startsWith("/")
      ? resolve(this.#root, source.slice(1))
      : importer && !importer.startsWith("\0")
        ? resolve(dirname(importer), source)
        : resolve(this.#root, source);

    // A virtual `.js` id keeps Vite's HTML plugin from treating the generated
    // JavaScript as markup.
    return `${VIRTUAL_PREFIX}${file}${VIRTUAL_SUFFIX}`;
  }

  onTransformIndexHtml(html, context) {
    const page = context.filename && resolve(context.filename);
    if (!page || !this.#pages.templatesFor(page)) return html;

    return inject(html, (indent) => this.#pages.markupFor(page, indent));
  }

  onWriteBundle(options) {
    if (!this.#emitHtml || !options.dir) return;

    for (const page of this.#pages.pagePaths()) {
      const html = readFileSync(page, "utf8");
      const output = inject(html, (indent) => this.#pages.markupFor(page, indent));
      writeFileSync(join(options.dir, basename(page)), output);
    }
  }
}

/** @param {HtmlTemplatesOptions} [options] */
export function htmlTemplates(options) {
  return new TemplatePlugin(options).plugin();
}

/**
 * Insert markup before `</body>`, at the indentation of its siblings.
 *
 * @param {string} html
 * @param {(indent: string) => string} markupFor
 */
export function inject(html, markupFor) {
  const lines = html.split("\n");
  const closeIndex = lines.findIndex((line) => line.trim() === "</body>");

  if (closeIndex === -1) {
    return `${html.trimEnd()}\n\n${markupFor("")}\n`;
  }

  const closeIndent = leading(lines[closeIndex]);
  const sibling = lines
    .slice(0, closeIndex)
    .reverse()
    .find((line) => line.trim());
  const siblingIndent = sibling ? leading(sibling) : closeIndent;
  const indent = siblingIndent.length > closeIndent.length ? siblingIndent : `${closeIndent}  `;

  const before = lines.slice(0, closeIndex);
  while (before.length > 0 && !before[before.length - 1].trim()) before.pop();

  return [...before, "", ...markupFor(indent).split("\n"), "", ...lines.slice(closeIndex)].join(
    "\n",
  );
}

/** @param {string} line */
function leading(line) {
  return line.match(/^[ \t]*/)?.[0] ?? "";
}

/**
 * One diagnostic per line, with a relative file and a 1-based position.
 *
 * @param {(import("./pages.js").FileDiagnostic)[]} diagnostics
 * @param {string} [root]
 * @returns {string}
 */
export function formatDiagnostics(diagnostics, root = "") {
  return diagnostics
    .map((item) => {
      const file = root ? relative(root, item.file).split(sep).join("/") : item.file;
      const line = item.line ?? 1;
      const column = item.column ?? 1;
      return `${file}:${line}:${column} [${item.code}] ${item.messageText}`;
    })
    .join("\n");
}
