// The built-in normalisation rules.
//
// Each rule is a total function: a non-string is returned unchanged, so a
// nullable column stays nullable and a number keeps its type.

export class Normalisers {
  /** Trims leading and trailing whitespace, preserving internal whitespace. */
  static text(value: unknown): unknown {
    return typeof value === "string" ? value.trim() : value;
  }

  /** Trims and lowercases. */
  static email(value: unknown): unknown {
    return typeof value === "string" ? value.trim().toLowerCase() : value;
  }

  /** Trims and uppercases. */
  static sku(value: unknown): unknown {
    return typeof value === "string" ? value.trim().toUpperCase() : value;
  }

  /**
   * Normalises presentation of a phone number. When `countryCode` is given, a
   * national number (`0712…`) and a bare subscriber number gain that prefix;
   * otherwise only formatting is removed.
   */
  static phone(value: unknown, countryCode = ""): unknown {
    if (typeof value !== "string") return value;

    const trimmed = value.trim();
    if (trimmed === "") return trimmed;

    const international = trimmed.startsWith("+");
    const digits = trimmed.replace(/\D/g, "");
    if (digits === "") return trimmed;
    if (international || countryCode === "") return `+${digits}`;

    const national = countryCode.replace(/\D/g, "");
    if (digits.startsWith(national)) return `+${digits}`;
    if (digits.startsWith("0")) return `+${national}${digits.slice(1)}`;
    if (digits.length === 9) return `+${national}${digits}`;
    return `+${digits}`;
  }
}
