// Deterministic names for generated modules.
//
// Every name is derived from the schema table or column name, never from the
// file a migration happened to define it in. Two runs over the same schema
// therefore produce byte-identical output.

const SEGMENTS = /[A-Za-z0-9]+/g;

/** `sales_summary` -> `SalesSummary`, `mpesa_receipts` -> `MpesaReceipts`. */
export function pascal(value: string): string {
  const parts = value.match(SEGMENTS) ?? [];
  const joined = parts.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("");

  if (joined === "") return "Table";
  return /^[A-Za-z_]/.test(joined) ? joined : `T${joined}`;
}

/** `sales_summary` -> `salesSummary`. */
export function camel(value: string): string {
  const value_ = pascal(value);
  return value_.charAt(0).toLowerCase() + value_.slice(1);
}

/** `SalesSummary` -> `sales_summary`. */
export function snake(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

/** A property or object key, quoted only when it is not a plain identifier. */
export function quoteKey(value: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(value) ? value : JSON.stringify(value);
}
