// Reads the committed `schema.json`.
//
// The file carries the fingerprint of its own tables. If the two disagree it
// was edited by hand, and the reader refuses it.

import { SchemaReader } from "./SchemaReader.js";
import {
  SchemaError,
  type Schema,
  type SchemaBody,
  type TableSchema,
  type ViewSchema,
} from "./types.js";

export class JsonReader extends SchemaReader {
  private claimed: string | undefined;

  constructor(private readonly text: string) {
    super();
  }

  override load(): SchemaBody {
    let parsed: unknown;
    try {
      parsed = JSON.parse(this.text);
    } catch (error) {
      throw new SchemaError(
        "INVALID_JSON",
        `schema.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    if (!JsonReader.isRecord(parsed) || !Array.isArray(parsed.tables)) {
      throw new SchemaError("INVALID_SCHEMA", 'schema.json must have a "tables" array.');
    }

    this.claimed = typeof parsed.fingerprint === "string" ? parsed.fingerprint : undefined;
    return {
      tables: parsed.tables as TableSchema[],
      ...(Array.isArray(parsed.views) ? { views: parsed.views as ViewSchema[] } : {}),
    };
  }

  protected override verify(schema: Schema): void {
    if (this.claimed === undefined || this.claimed === schema.fingerprint) return;
    throw new SchemaError(
      "STALE_FINGERPRINT",
      `schema.json says ${this.claimed} but its tables fingerprint to ${schema.fingerprint}. Regenerate the file instead of editing it.`,
    );
  }

  private static isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
}
