/** File extension handled by Kerpa's template tooling. */
export declare const TEMPLATE_EXTENSION: ".template.html";

export interface TemplateDiagnostic {
  messageText: string;
  start: number;
  length: number;
  code: number;
  /** 1-based line, when the source is known. */
  line?: number;
  /** 1-based column, when the source is known. */
  column?: number;
}

export interface TemplateSlot {
  name: string;
  type: "string" | "number" | "boolean";
}

export interface TemplateRef {
  name: string;
  /** Lowercase tag name from the markup. */
  tag: string;
  /** Generated DOM interface, e.g. `HTMLButtonElement`. */
  type: string;
}

export interface TemplateList {
  name: string;
  /** Full template id of the row, e.g. `mocho-cart-line`. */
  item: string;
  /** Stable key field on the child data. */
  key?: string;
}

export interface TemplateBinding {
  /** Field on `*Data`. */
  name: string;
  operation?: "show" | "attr" | "prop" | "class" | "style" | "html";
  target?: string;
}

export interface TemplateField {
  name: string;
  kind: "slot" | "list";
  type?: "string" | "number" | "boolean";
  item?: string;
  key?: string;
}

export interface ParseOptions {
  /** Used for the filename/id check (`1007`). */
  fileName?: string;
}

export interface ParseResult {
  template: Template | undefined;
  diagnostics: TemplateDiagnostic[];
}

export declare class Template {
  readonly element: HTMLTemplateElement;
  readonly source: string;
  readonly slots: TemplateSlot[];
  readonly refs: TemplateRef[];
  readonly lists: TemplateList[];
  readonly bindings: TemplateBinding[];
  /** Every `*Data` field in document order. */
  readonly fields: TemplateField[];
  readonly diagnostics: TemplateDiagnostic[];
  constructor(
    element: HTMLTemplateElement,
    source: string,
    model: {
      slots: TemplateSlot[];
      refs: TemplateRef[];
      lists: TemplateList[];
      bindings: TemplateBinding[];
      fields: TemplateField[];
    },
    diagnostics: TemplateDiagnostic[],
  );
  static parse(content: string, options?: ParseOptions): ParseResult;
  get id(): string;
  /** `user-card` -> `UserCardData`. */
  get dataType(): string;
  /** `user-card` -> `UserCardRefs`. */
  get refsType(): string;
  get html(): string;
  get page(): string | undefined;
  /** Declared `*Data` fields by name. */
  fieldMap(): Map<string, TemplateField>;
  /** The TypeScript module TypeScript sees for this file. */
  moduleSource(options?: { importSpecifier?: (id: string) => string }): string;
  /** The browser module the Vite plugin returns for this file. */
  browserSource(): string;
  /** Re-indent the markup at any depth. */
  format(indent?: string): string;
  /**
   * The JavaScript source for the `createTemplate` factory exported by every
   * browser module. Exposed so callers can test the generated output without
   * parsing the full `browserSource()` string.
   */
  createTemplateSource(): string;
}

export interface DiscoverOptions {
  root?: string;
  templatesDir?: string;
  page?: string;
}

export interface FileDiagnostic extends TemplateDiagnostic {
  file: string;
}

export declare class Pages {
  readonly root: string;
  readonly templatesDir: string;
  readonly fallbackPage: string;
  readonly byPage: Map<string, Template[]>;
  readonly byId: Map<string, string>;
  readonly byTemplateId: Map<string, Template>;
  readonly localDiagnostics: FileDiagnostic[];
  constructor(root: string, templatesDir: string, fallbackPage: string);
  static discover(options?: DiscoverOptions): Pages;
  get size(): number;
  templatesFor(page: string): Template[] | undefined;
  templates(): Template[];
  pagePaths(): string[];
  markupFor(page: string, indent?: string): string;
  add(file: string): void;
  specifierFor(fromFile: string): (id: string) => string;
  /** Every diagnostic: per-file plus duplicate id, filename, key, item and cycle. */
  check(): FileDiagnostic[];
  cycles(): FileDiagnostic[];
  pageFor(file: string, template: Template): string;
}

/** Find a template file by id, walking up from a directory. */
export declare function findTemplate(id: string, fromDir: string): string | undefined;

/** A relative import specifier from `fromDir` to `target`. */
export declare function importSpecifier(fromDir: string, target: string): string;

export interface ExtractedTemplate {
  id: string;
  markup: string;
}

export interface Extraction {
  templates: ExtractedTemplate[];
  /** Markup with every `<template>` block removed. */
  page: string;
  diagnostics: string[];
}

/** Split one document into a page and its `<template>` files. */
export declare function extract(html: string): Extraction;
