// Deterministic names for generated modules.
//
// Every name is derived from the schema table or column name, never from the
// file a migration happened to define it in. Two runs over the same schema
// therefore produce byte-identical output.

export class Naming {
  private static readonly SEGMENTS = /[A-Za-z0-9]+/g;

  /** `sales_summary` -> `SalesSummary`, `mpesa_receipts` -> `MpesaReceipts`. */
  static pascal(value: string): string {
    const parts = value.match(Naming.SEGMENTS) ?? [];
    const joined = parts.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("");

    if (joined === "") return "Table";
    return /^[A-Za-z_]/.test(joined) ? joined : `T${joined}`;
  }

  /** `sales_summary` -> `salesSummary`. */
  static camel(value: string): string {
    const name = Naming.pascal(value);
    return name.charAt(0).toLowerCase() + name.slice(1);
  }

  /** `SalesSummary` -> `sales_summary`. */
  static snake(value: string): string {
    return value
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .replace(/([A-Z])([A-Z][a-z])/g, "$1_$2")
      .replace(/[^A-Za-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .toLowerCase();
  }

  /** `SalesSummary` -> `sales-summary`, safe for a custom-element tag. */
  static kebab(value: string): string {
    return Naming.snake(value).replaceAll("_", "-");
  }

  /** A property or object key, quoted only when it is not a plain identifier. */
  static quoteKey(value: string): string {
    return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(value) ? value : JSON.stringify(value);
  }

  /** The API getter for a table, kept away from names a class cannot expose. */
  static apiGetter(tableName: string): string {
    const name = Naming.camel(tableName);
    if (name === "constructor" || name === "__proto__" || name === "prototype") {
      return `${name}Table`;
    }
    return name;
  }
}
