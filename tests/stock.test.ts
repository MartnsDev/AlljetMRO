import { describe, it, expect } from "vitest";
import { parseCommand } from "../src/lib/domain/commands";
import { stockAvailability } from "../src/lib/domain/stock";
const id = "00000000-0000-4000-8000-000000000001";
const parse = (data: Record<string, unknown>) =>
  parseCommand({
    action: "stock",
    reason: "Conferência de estoque",
    data: { lot_id: id, quantity: 1, ...data },
  });
describe("stock commands", () => {
  it("requires exact reservation, transfer destination and reviewed verification version", () => {
    for (const data of [
      { kind: "transfer" },
      { kind: "release" },
      { kind: "consume_reserved" },
      { kind: "verify", condition: "serviceable", documentation: "complete" },
      { kind: "receive", reservation_id: id },
      { kind: "discard", destination_id: id },
      { kind: "receive", condition: "serviceable" },
    ])
      expect(() => parse(data)).toThrow();
    expect(
      parse({ kind: "transfer", destination_id: id }).data?.destination_id,
    ).toBe(id);
    expect(
      parse({
        kind: "verify",
        version: 2,
        condition: "serviceable",
        documentation: "complete",
      }).data?.version,
    ).toBe(2);
  });
  it("rejects nonfinite, zero, negative and excessive quantities while preserving fractions", () => {
    for (const quantity of [-1, 0, NaN, Infinity, 1e12 + 1])
      expect(() => parse({ kind: "receive", quantity })).toThrow();
    expect(parse({ kind: "receive", quantity: 0.25 }).data?.quantity).toBe(
      0.25,
    );
  });
});
describe("stock presentation", () => {
  const lot = {
    quantity: 10,
    reserved: 3,
    condition: "serviceable",
    documentation: "complete",
    expires_at: "2026-12-04",
  };
  const context = { locationActive: true, catalogActive: true };
  it("keeps reserved stock separate and includes expiration day in São Paulo", () => {
    expect(stockAvailability(lot, context, "2026-12-04")).toMatchObject({
      physical: 10,
      reserved: 3,
      free: 7,
      available: 7,
    });
    expect(stockAvailability(lot, context, "2026-12-05").available).toBe(0);
  });
  it("shows no usable balance for blocked or invalid stock", () => {
    for (const change of [
      { condition: "pending" },
      { documentation: "pending" },
      { quantity: NaN },
      { reserved: 11 },
      { archived_at: "2026-12-01" },
    ])
      expect(
        stockAvailability({ ...lot, ...change }, context, "2026-12-04")
          .available,
      ).toBe(0);
    expect(
      stockAvailability(
        lot,
        { ...context, locationActive: false },
        "2026-12-04",
      ).available,
    ).toBe(0);
  });
});
