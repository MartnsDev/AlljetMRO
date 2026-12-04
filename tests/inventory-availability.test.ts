import { beforeEach, it, expect, vi } from "vitest";
const fake = vi.hoisted(() => ({ db: vi.fn() }));
vi.mock("../src/lib/server/db", () => ({ db: fake.db }));
import { requireInventoryAvailable } from "../src/lib/server/inventory-availability";
beforeEach(() => vi.clearAllMocks());
it("blocks inventory mutation on an unmigrated schema without treating other failures as availability", async () => {
  const check = vi.fn();
  fake.db.mockReturnValue({
    from: () => ({ select: () => ({ limit: check }) }),
  });
  check.mockResolvedValue({
    error: { code: "42703", message: "missing column" },
  });
  await expect(
    requireInventoryAvailable({ action: "inventory_count", reason: "Teste" }),
  ).rejects.toThrow("INVENTORY_UNAVAILABLE");
  check.mockResolvedValue({ error: Error("network failure") });
  await expect(
    requireInventoryAvailable({ action: "inventory_close", reason: "Teste" }),
  ).rejects.toThrow("network failure");
  check.mockResolvedValue({ error: null });
  await expect(
    requireInventoryAvailable({
      action: "inventory_reconcile",
      reason: "Teste",
    }),
  ).resolves.toBeUndefined();
});
it("keeps unrelated operations independent from the inventory migration", async () => {
  await requireInventoryAvailable({ action: "stock", reason: "Teste" });
  expect(fake.db).not.toHaveBeenCalled();
});
