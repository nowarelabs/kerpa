// Generated TypeScript contracts for one template.
//
// The mapper owns the translation from markup to types. This module only turns
// a parsed `Template` model into source text; it never reads the DOM and never
// decides what is valid.
//
// Two interfaces are emitted for every template:
//  - `*Data`  — one field per `data-slot` and per `data-each`.
//  - `*Refs`  — one field per `data-ref`, typed from the tag's DOM interface.
//
// Custom-element refs stay `HTMLElement`. The template contract never imports
// the element class, so there is no template -> class -> template type cycle.

/** DOM interface for an HTML tag, typed by tag name. */
const HTML_INTERFACES = {
  a: "HTMLAnchorElement",
  area: "HTMLAreaElement",
  audio: "HTMLAudioElement",
  base: "HTMLBaseElement",
  blockquote: "HTMLQuoteElement",
  br: "HTMLBRElement",
  button: "HTMLButtonElement",
  canvas: "HTMLCanvasElement",
  caption: "HTMLTableCaptionElement",
  col: "HTMLTableColElement",
  colgroup: "HTMLTableColElement",
  data: "HTMLDataElement",
  datalist: "HTMLDataListElement",
  del: "HTMLModElement",
  details: "HTMLDetailsElement",
  dialog: "HTMLDialogElement",
  div: "HTMLDivElement",
  dl: "HTMLDListElement",
  embed: "HTMLEmbedElement",
  fieldset: "HTMLFieldSetElement",
  form: "HTMLFormElement",
  h1: "HTMLHeadingElement",
  h2: "HTMLHeadingElement",
  h3: "HTMLHeadingElement",
  h4: "HTMLHeadingElement",
  h5: "HTMLHeadingElement",
  h6: "HTMLHeadingElement",
  head: "HTMLHeadElement",
  hr: "HTMLHRElement",
  html: "HTMLHtmlElement",
  iframe: "HTMLIFrameElement",
  img: "HTMLImageElement",
  input: "HTMLInputElement",
  ins: "HTMLModElement",
  label: "HTMLLabelElement",
  legend: "HTMLLegendElement",
  li: "HTMLLIElement",
  link: "HTMLLinkElement",
  map: "HTMLMapElement",
  menu: "HTMLMenuElement",
  meta: "HTMLMetaElement",
  meter: "HTMLMeterElement",
  object: "HTMLObjectElement",
  ol: "HTMLOListElement",
  optgroup: "HTMLOptGroupElement",
  option: "HTMLOptionElement",
  output: "HTMLOutputElement",
  p: "HTMLParagraphElement",
  picture: "HTMLPictureElement",
  pre: "HTMLPreElement",
  progress: "HTMLProgressElement",
  script: "HTMLScriptElement",
  select: "HTMLSelectElement",
  slot: "HTMLSlotElement",
  source: "HTMLSourceElement",
  span: "HTMLSpanElement",
  style: "HTMLStyleElement",
  table: "HTMLTableElement",
  tbody: "HTMLTableSectionElement",
  td: "HTMLTableCellElement",
  template: "HTMLTemplateElement",
  textarea: "HTMLTextAreaElement",
  tfoot: "HTMLTableSectionElement",
  th: "HTMLTableCellElement",
  thead: "HTMLTableSectionElement",
  time: "HTMLTimeElement",
  title: "HTMLTitleElement",
  tr: "HTMLTableRowElement",
  track: "HTMLTrackElement",
  ul: "HTMLUListElement",
  video: "HTMLVideoElement",
};

const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";

/**
 * The DOM interface a `data-ref` resolves to.
 *
 * Known HTML tags get their concrete interface; custom elements and unknown
 * HTML tags get `HTMLElement`; non-HTML namespaces (SVG, MathML) get `Element`,
 * because the developer doc keeps foreign content out of the typed ref cache.
 *
 * @param {string} tag
 * @param {string | null} [namespace]
 */
export function domInterface(tag, namespace) {
  if (namespace && namespace !== HTML_NAMESPACE) return "Element";
  return HTML_INTERFACES[tag] ?? "HTMLElement";
}

/**
 * @param {string} id `user-card`
 * @returns {string} `UserCard`
 */
export function pascalCase(id) {
  return id
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join("");
}

/**
 * The source TypeScript sees for a template file.
 *
 * @param {import("./template.js").Template} template
 * @param {{ importSpecifier?: (id: string) => string }} [options]
 * @returns {string}
 */
export function moduleSource(template, options = {}) {
  const importSpecifier = options.importSpecifier ?? defaultImportSpecifier;
  /** @type {Map<string, string>} child id -> local type name */
  const childTypes = new Map();

  for (const field of template.fields) {
    if (field.kind !== "list") continue;
    const name = pascalCase(field.item);
    childTypes.set(field.item, `${name}Data`);
  }

  const imports = [...childTypes]
    .map(([id, typeName]) => `import type { ${typeName} } from "${importSpecifier(id)}";\n`)
    .join("");

  const fields = template.fields.map((field) => {
    const type = field.kind === "list" ? `${childTypes.get(field.item)}[]` : field.type;
    return `  ${field.name}: ${type};`;
  });

  const data = fields.length
    ? `export interface ${template.dataType} {\n${fields.join("\n")}\n}`
    : `export type ${template.dataType} = Record<never, never>;`;

  const refs = template.refs.map((ref) => `  ${propertyKey(ref.name)}: ${ref.type};`);
  const refsType = refs.length
    ? `export interface ${template.refsType} {\n${refs.join("\n")}\n}`
    : `export type ${template.refsType} = Record<never, never>;`;

  /** @type {string[]} */
  const parts = [];
  if (imports) parts.push(imports.trimEnd(), "");
  parts.push(
    data,
    "",
    refsType,
    "",
    `declare const template: HTMLTemplateElement & { readonly id: ${JSON.stringify(template.id)} };`,
    "export default template;",
    "",
    "/** Create the row element for a `data-each` list. Injected into `BaseTemplate` for testability. */",
    "export declare function createTemplate(tag: string): HTMLElement;",
    "",
  );
  return parts.join("\n");
}

/**
 * A TypeScript property key: bare when it is an identifier, quoted otherwise.
 *
 * @param {string} name
 */
function propertyKey(name) {
  return /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);
}

/**
 * The import specifier used when the template graph is not discovered, for
 * example inside the content-mapper process. Sibling templates only; the Vite
 * plugin and `generate-types` supply a discovered resolver instead.
 *
 * @param {string} id
 */
export function defaultImportSpecifier(id) {
  return `./${id}.template.html`;
}
