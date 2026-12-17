import { beforeEach, expect, it, vi } from "vitest";
const fake = vi.hoisted(() => ({
  db: vi.fn(),
  session: vi.fn(),
  elevate: vi.fn(),
  ready: vi.fn(),
}));
vi.mock("../src/lib/server/db", () => ({ db: fake.db }));
vi.mock("../src/lib/server/auth", () => ({
  session: fake.session,
  requireElevation: fake.elevate,
}));
vi.mock("../src/lib/server/components", () => ({
  componentsReady: fake.ready,
}));
import { workOrderReport } from "../src/lib/server/work-order-report";

const id = "00000000-0000-4000-8000-000000000001";
const calls: { table: string; method: string; args: unknown[] }[] = [];
let missing = false;
let failed = "";
let literalIdentifiers = false;
beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  missing = false;
  failed = "";
  literalIdentifiers = false;
  fake.session.mockResolvedValue({ id: "session" });
  fake.ready.mockResolvedValue(true);
  fake.db.mockImplementation(() => ({
    from(table: string) {
      const result = {
        error: failed === table ? Error("database unavailable") : null,
        count: 26,
        data:
          table === "component_installations"
            ? [
                {
                  work_order_id: id,
                  removal_work_order_id: "another-order",
                  position: "Motor",
                  installed_at: null,
                  removed_at: "2026-12-14",
                  created_at: "2026-12-14T12:00:00Z",
                  installation_snapshot: {
                    catalog: {
                      name: literalIdentifiers ? "closed" : "Motor",
                      part_number: literalIdentifiers ? "pending" : "00001234",
                    },
                    unit: {
                      serial_number: literalIdentifiers ? "active" : "00005678",
                    },
                  },
                },
              ]
            : [],
      };
      const query: Record<string, unknown> = {};
      for (const method of ["select", "eq", "is", "order", "or"])
        query[method] = (...args: unknown[]) => {
          calls.push({ table, method, args });
          return query;
        };
      query.range = (...args: unknown[]) => {
        calls.push({ table, method: "range", args });
        return Promise.resolve(result);
      };
      query.maybeSingle = async () => ({
        data: missing
          ? null
          : {
              id,
              number: 42,
              name: "OS TESTE",
              created_at: "2026-12-14T12:00:00Z",
            },
        error: null,
      });
      return query;
    },
  }));
});
it("scopes every section to the selected order with exact totals and a bounded second page", async () => {
  const report = await workOrderReport(id, 2);
  expect(report.number).toBe("42");
  expect(report.sections.every((section) => section.total === 26)).toBe(true);
  for (const table of [
    "maintenance_tasks",
    "tool_checkouts",
    "stock_movements",
  ]) {
    expect(calls).toContainEqual({
      table,
      method: "eq",
      args: ["work_order_id", id],
    });
    expect(calls).toContainEqual({ table, method: "range", args: [25, 49] });
  }
  expect(calls).toContainEqual({
    table: "document_links",
    method: "eq",
    args: ["entity", "work_orders"],
  });
  expect(calls).toContainEqual({
    table: "document_links",
    method: "eq",
    args: ["entity_id", id],
  });
  expect(calls).toContainEqual({
    table: "component_installations",
    method: "or",
    args: ["work_order_id.eq." + id + ",removal_work_order_id.eq." + id],
  });
  const lines = report.sections[4].items[0].lines.join("\n");
  expect(lines).toContain("00001234");
  expect(lines).toContain("00005678");
  expect(lines).toContain("Instalação informada: Não informada");
  expect(lines).not.toContain("Remoção informada");
});
it("distinguishes an unavailable component module from an empty history", async () => {
  fake.ready.mockResolvedValue(false);
  const report = await workOrderReport(id, 1);
  expect(report.sections[4].total).toBeNull();
  expect(calls.some((call) => call.table === "component_installations")).toBe(
    false,
  );
});
it("refuses invalid IDs before constructing the component OR filter", async () => {
  await expect(workOrderReport(id + ",id.neq.any", 1)).rejects.toThrow();
  expect(fake.db).not.toHaveBeenCalled();
});
it("stops before related reads when the order does not exist", async () => {
  missing = true;
  await expect(workOrderReport(id, 1)).rejects.toThrow("NOT_FOUND");
  expect(calls.every((call) => call.table === "work_orders")).toBe(true);
});
it("surfaces a failed section instead of presenting it as an empty result", async () => {
  failed = "stock_movements";
  await expect(workOrderReport(id, 1)).rejects.toThrow("database unavailable");
});
it("requires administrative access before any service-role query", async () => {
  fake.elevate.mockImplementationOnce(() => {
    throw Error("REAUTH_REQUIRED");
  });
  await expect(workOrderReport(id, 1)).rejects.toThrow("REAUTH_REQUIRED");
  expect(fake.db).not.toHaveBeenCalled();
});

it("preserves literal names, P/N and S/N even when they match enum keys", async () => {
  literalIdentifiers = true;
  const report = await workOrderReport(id, 1);
  const component = report.sections[4].items[0];
  expect(component.title).toBe("closed");
  expect(component.lines).toContain("P/N registrado na instalação: pending");
  expect(component.lines).toContain("S/N registrado na instalação: active");
});
