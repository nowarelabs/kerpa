/** File extension handled by Kerpa's template tooling. */
export declare const TEMPLATE_EXTENSION: ".template.html";

export interface TemplateDiagnostic {
  messageText: string;
  start: number;
  length: number;
  code: number;
}

export interface TemplateSlot {
  name: string;
  type: "string" | "number" | "boolean";
}

export declare class Template {
  readonly element: HTMLTemplateElement;
  readonly slots: TemplateSlot[];
  readonly diagnostics: TemplateDiagnostic[];
  constructor(
    element: HTMLTemplateElement,
    slots: TemplateSlot[],
    diagnostics: TemplateDiagnostic[],
  );
  static parse(content: string): {
    template: Template | undefined;
    diagnostics: TemplateDiagnostic[];
  };
  get id(): string;
  /** `user-card` -> `UserCardData`. */
  get dataType(): string;
  get html(): string;
  get page(): string | undefined;
  /** The TypeScript module TypeScript sees for this file. */
  moduleSource(): string;
  /** The browser module the Vite plugin returns for this file. */
  browserSource(): string;
  /** Re-indent the markup at any depth. */
  format(indent?: string): string;
}

export interface DiscoverOptions {
  root?: string;
  templatesDir?: string;
  page?: string;
}

export declare class Pages {
  readonly root: string;
  readonly templatesDir: string;
  readonly fallbackPage: string;
  readonly byPage: Map<string, Template[]>;
  readonly byId: Map<string, string>;
  constructor(root: string, templatesDir: string, fallbackPage: string);
  static discover(options?: DiscoverOptions): Pages;
  get size(): number;
  templatesFor(page: string): Template[] | undefined;
  templates(): Template[];
  pagePaths(): string[];
  markupFor(page: string, indent?: string): string;
  add(file: string): void;
  pageFor(file: string, template: Template): string;
}
