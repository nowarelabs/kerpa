// Small DOM builder used by every screen.
//
// The app never assigns `innerHTML`: elements are created, attributes set and
// children appended. That keeps the bundle compatible with Kerpa's verifier and
// makes every user-supplied string text, never markup.

export type Child = Node | string | number | null | undefined | false;

export interface Props {
  class?: string;
  text?: string | number;
  title?: string;
  id?: string;
  role?: string;
  type?: string;
  value?: string | number;
  placeholder?: string;
  disabled?: boolean;
  hidden?: boolean;
  tabIndex?: number;
  dataset?: Record<string, string>;
  style?: Partial<CSSStyleDeclaration>;
  attrs?: Record<string, string>;
  on?: Partial<{
    [K in keyof HTMLElementEventMap]: (event: HTMLElementEventMap[K]) => void;
  }>;
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  children: Child[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);

  if (props.class !== undefined) node.className = props.class;
  if (props.text !== undefined) node.textContent = String(props.text);
  if (props.title !== undefined) node.title = props.title;
  if (props.id !== undefined) node.id = props.id;
  if (props.role !== undefined) node.setAttribute("role", props.role);
  if (props.type !== undefined) node.setAttribute("type", props.type);
  if (props.value !== undefined && "value" in node) {
    (node as HTMLInputElement).value = String(props.value);
  }
  if (props.placeholder !== undefined) node.setAttribute("placeholder", props.placeholder);
  if (props.disabled !== undefined && "disabled" in node) {
    (node as HTMLButtonElement).disabled = props.disabled;
  }
  if (props.hidden !== undefined) node.hidden = props.hidden;
  if (props.tabIndex !== undefined) node.tabIndex = props.tabIndex;
  if (props.dataset !== undefined) {
    for (const [key, value] of Object.entries(props.dataset)) node.dataset[key] = value;
  }
  if (props.style !== undefined) Object.assign(node.style, props.style);
  if (props.attrs !== undefined) {
    for (const [key, value] of Object.entries(props.attrs)) node.setAttribute(key, value);
  }
  if (props.on !== undefined) {
    for (const [event, handler] of Object.entries(props.on)) {
      node.addEventListener(event, handler as EventListener);
    }
  }

  append(node, children);
  return node;
}

export function append(parent: Node, children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    parent.appendChild(typeof child === "object" ? child : document.createTextNode(String(child)));
  }
}

export function clear(node: Element): void {
  node.replaceChildren();
}

export function timeAgo(ms: number): string {
  if (ms === 0) return "never";
  const seconds = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}
