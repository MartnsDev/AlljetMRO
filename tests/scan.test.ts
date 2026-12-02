import { describe, expect, it } from "vitest";
import {
  parseScanInput,
  scanDestination,
  exactScanPattern,
  labelEntities,
} from "../src/lib/domain/scan";
const origin = "https://hangar.example.invalid",
  id = "00000000-0000-4000-8000-000000000001";
describe("scanner input integrity", () => {
  it.each(labelEntities)(
    "keeps existing and material labels scoped to %s",
    (entity) => {
      expect(
        parseScanInput(origin + `/records/${entity}/${id}`, origin),
      ).toEqual({ kind: "record", entity, id });
    },
  );
  it.each(["00001234", "PN-001/A", "S_N.001", "1234567890128"])(
    "preserves exact identifier %s",
    (value) => {
      expect(parseScanInput(value + "\r\n", origin)).toEqual({
        kind: "identifier",
        value,
      });
    },
  );
  it.each([
    "",
    "A".repeat(101),
    "A".repeat(501),
    "javascript:alert(1)",
    "https://foreign.invalid/records/tools/" + id,
    "//foreign.invalid/records/tools/" + id,
    "/api/operations",
    "/records/stock_lots/invalid",
    "/records/tools/" + id + "?next=/api/jobs",
    "<script>alert(1)</script>",
    "ABC\u0000DEF",
    "ABC\u202eDEF",
  ])("rejects malformed payload without truncation", (value) => {
    expect(() => parseScanInput(value, origin)).toThrow("INVALID_SCAN");
    expect(scanDestination(value, origin)).toBeNull();
  });
  it("escapes pattern wildcards instead of broadening an exact lookup", () => {
    expect(exactScanPattern("PN_10%\\A")).toBe("PN\\_10\\%\\\\A");
  });
});
