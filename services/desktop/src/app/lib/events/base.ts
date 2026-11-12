export class BaseEvent<TDetail = unknown> extends CustomEvent<TDetail> {
  constructor(type: string, detail: TDetail) {
    super(type, {
      detail,
      bubbles: false,
      composed: true,
      cancelable: false,
    });
  }
}

/** Specific strongly typed store events */
export class ChangeEvent extends BaseEvent<void> {
  constructor() {
    super("change", undefined);
  }
}

export class ToastEvent extends BaseEvent<string> {
  constructor(message: string) {
    super("toast", message);
  }
}
