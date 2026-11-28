import { describe, expect, it } from "vite-plus/test";

import { scanSql } from "../src/sql.js";

describe("SQL lexical contract", () => {
  it("keeps quoted syntax and comments out of the token stream", () => {
    const scan = scanSql(`SELECT ';', '?', ':fake', ";", "?" -- ; :line
      /* ; ? @block */ WHERE id = :id;`);

    expect(scan.diagnostics).toEqual([]);
    expect(scan.paramNames).toEqual(["id"]);
    expect(scan.placeholders).toEqual(["id"]);
    expect(scan.tokens.filter((token) => token.kind === "semicolon")).toHaveLength(1);
    expect(scan.tokens.filter((token) => token.kind === "positional")).toHaveLength(0);
    expect(scan.sql).toContain("WHERE id = ?;");
  });

  it("accepts the same Unicode and dollar-containing parameter names everywhere", () => {
    const scan = scanSql("SELECT :café, @na$me, $id, :café");

    expect(scan.paramNames).toEqual(["café", "na$me", "id"]);
    expect(scan.placeholders).toEqual(["café", "na$me", "id", "café"]);
    expect(scan.sql).toBe("SELECT ?, ?, ?, ?");
  });

  it("reports unterminated comments and quoted values with source offsets", () => {
    expect(scanSql("SELECT 1 /* open").diagnostics[0]).toMatchObject({
      start: 9,
      messageText: expect.stringContaining("unterminated block comment"),
    });
    expect(scanSql("SELECT 'open").diagnostics[0]).toMatchObject({
      start: 7,
      messageText: expect.stringContaining("unterminated quoted value"),
    });
  });
});
