import { describe, expect, it } from "vitest";
import {
  partIdentifier,
  partIdentifierKey,
  readPartQuery,
} from "../src/lib/domain/part-identity";
describe("part identity", () => {
  it("preserves identifiers and rejects truncation and invisible input", () => {
    expect(partIdentifier.parse("  0000-0O_%<tag>  ")).toBe("0000-0O_%<tag>");
    expect(partIdentifier.parse("P".repeat(200))).toHaveLength(200);
    for (const value of ["P".repeat(201), "PN\n", "P\u200bN", ""])
      expect(partIdentifier.safeParse(value).success).toBe(false);
    expect(() => readPartQuery({ part_number: ["PN"] })).toThrow();
  });
  it("compares case and surrounding space without changing zeroes or punctuation", () => {
    expect(partIdentifierKey(" pn-AbC ")).toBe("pn-abc");
    expect(partIdentifierKey("0000")).not.toBe(partIdentifierKey("0"));
    expect(partIdentifierKey("0-O")).not.toBe(partIdentifierKey("O-0"));
    expect(
      readPartQuery({ part_number: "PN_%", serial_number: "0000" }),
    ).toEqual({ pn: "PN_%", sn: "0000", catalogId: "" });
  });
});
