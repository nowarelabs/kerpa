import { BaseTemplate } from "./base";
import userCardTpl, { type UserCardData } from "./user-card.template.html";

export class UserCardTemplate extends BaseTemplate<UserCardData> {
  constructor(tpl: HTMLTemplateElement = userCardTpl) {
    super(tpl);
  }

  render(data: UserCardData): DocumentFragment {
    const fragment = this.clone();
    fragment.querySelector('[data-slot="name"]')!.textContent = data.name;
    fragment.querySelector('[data-slot="role"]')!.textContent = data.role;
    return fragment;
  }
}
