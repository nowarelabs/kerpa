export abstract class BaseTemplate<TData> {
  constructor(protected readonly template: HTMLTemplateElement) {}

  get id(): string {
    return this.template.id;
  }

  get html(): string {
    return this.template.outerHTML;
  }

  /** Clones the template's read-only DocumentFragment per MDN HTMLTemplateElement spec */
  protected clone(): DocumentFragment {
    return this.template.content.cloneNode(true) as DocumentFragment;
  }

  abstract render(data: TData): DocumentFragment;

  mount(container: Element, data: TData): void {
    container.appendChild(this.render(data));
  }
}
