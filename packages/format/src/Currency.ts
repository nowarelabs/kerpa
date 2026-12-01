// The process-wide display currency.
//
// Money is held as decimal currency units in the client and formatted only at
// the edge. The currency is a display choice, not data: switching it never
// changes a stored amount.

export class Currency {
  #code: string;

  constructor(code = "USD") {
    this.#code = Currency.normalise(code);
  }

  get code(): string {
    return this.#code;
  }

  set(code: string): void {
    this.#code = Currency.normalise(code);
  }

  format(amount: number): string {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: this.#code,
    }).format(amount);
  }

  private static normalise(code: string): string {
    return code.trim() === "" ? "USD" : code.trim().toUpperCase();
  }
}
