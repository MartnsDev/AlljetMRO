import { describe, expect, it } from "vitest";
import { parseCommand } from "../src/lib/domain/commands";
import {
  inventoryItemState,
  inventoryPage,
  type InventoryItem,
  type InventoryLot,
} from "../src/lib/domain/inventory";
const id = "00000000-0000-4000-8000-000000000001";
const command = (action: string, data: Record<string, unknown>) =>
  parseCommand({ action, data, reason: "Contagem isolada" });
const lot: InventoryLot = {
  id,
  catalog_id: id,
  code: "Lote",
  quantity: 10,
  reserved: 3,
  version: 4,
  location_id: id,
  archived_at: null,
};
const item: InventoryItem = {
  id,
  count_id: id,
  lot_id: id,
  expected: 10,
  counted: 8,
  reconciled: false,
  version: 1,
  lot_version: 4,
};
const parent = { status: "open", location_id: id };
describe("inventory input", () => {
  it("requires reviewed versions for counts, recounts and reconciliation", () => {
    for (const [action, data] of [
      ["inventory_count", { count_id: id, lot_id: id, counted: 0 }],
      ["inventory_recount", { id, version: 1, counted: 0 }],
      ["inventory_reconcile", { id }],
    ] as const)
      expect(() => command(action, data)).toThrow();
    expect(
      command("inventory_count", {
        count_id: id,
        lot_id: id,
        lot_version: 4,
        counted: 0,
      }).data?.counted,
    ).toBe(0);
    expect(
      command("inventory_recount", {
        id,
        version: 1,
        lot_version: 4,
        counted: 0.5,
      }).data?.counted,
    ).toBe(0.5);
  });
  it("rejects nonfinite, negative and excessive counts", () => {
    for (const counted of [NaN, Infinity, -1, 1e12 + 1])
      expect(() =>
        command("inventory_count", {
          count_id: id,
          lot_id: id,
          lot_version: 4,
          counted,
        }),
      ).toThrow();
  });
  it("bounds pagination and rejects repeated or malformed page values", () => {
    expect(inventoryPage("2")).toBe(2);
    expect(inventoryPage("999999999999999")).toBe(10000);
    for (const value of [["2", "3"], "-1", "2.5", undefined])
      expect(inventoryPage(value)).toBe(1);
  });
});
describe("inventory operations", () => {
  it("allows reconciliation only for the exact unchanged snapshot", () => {
    expect(inventoryItemState(item, lot, parent, true).canReconcile).toBe(true);
    expect(
      inventoryItemState(item, { ...lot, version: 6 }, parent, true),
    ).toMatchObject({ stale: true, canRecount: true, canReconcile: false });
  });
  it("requires recounting legacy snapshots and never reopens reconciled or closed records", () => {
    expect(
      inventoryItemState({ ...item, lot_version: null }, lot, parent, true),
    ).toMatchObject({ canRecount: true, canReconcile: false });
    expect(
      inventoryItemState({ ...item, reconciled: true }, lot, parent, true),
    ).toMatchObject({ canRecount: false, canReconcile: false });
    expect(
      inventoryItemState(item, lot, { ...parent, status: "closed" }, true),
    ).toMatchObject({ canRecount: false, canReconcile: false });
  });
  it("preserves reserved balance and location constraints while allowing repair of invalid old counts", () => {
    expect(
      inventoryItemState({ ...item, counted: 2 }, lot, parent, true),
    ).toMatchObject({ canRecount: true, canReconcile: false });
    expect(inventoryItemState(item, lot, parent, false).canRecount).toBe(false);
    expect(
      inventoryItemState({ ...item, counted: NaN }, lot, parent, true),
    ).toMatchObject({ canRecount: true, canReconcile: false });
  });
});
