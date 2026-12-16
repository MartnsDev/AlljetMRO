import { beforeEach, expect, it, vi } from "vitest";
const fake = vi.hoisted(() => ({
  session: vi.fn(),
  elevate: vi.fn(),
  limit: vi.fn(),
  data: vi.fn(),
  pdf: vi.fn(),
  audit: vi.fn(),
}));
vi.mock("../src/lib/server/auth", () => ({
  session: fake.session,
  requireElevation: fake.elevate,
  limit: fake.limit,
}));
vi.mock("../src/lib/server/work-order-report", () => ({
  workOrderReport: fake.data,
}));
vi.mock("../src/lib/server/audit", () => ({ audit: fake.audit }));
vi.mock("../src/lib/domain/work-order-report", async (original) => ({
  ...(await original<typeof import("../src/lib/domain/work-order-report")>()),
  workOrderPDF: fake.pdf,
}));
import { GET } from "../src/app/api/work-orders/[id]/report/route";
const id = "00000000-0000-4000-8000-000000000001";
function request(query = "") {
  return GET(
    new Request("http://localhost/api/work-orders/" + id + "/report" + query),
    { params: Promise.resolve({ id }) },
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  fake.session.mockResolvedValue({ id: "session", device_id: "device" });
  fake.data.mockResolvedValue({ number: "42", page: 1 });
  fake.pdf.mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
});
it("returns a private attachment only after required export auditing", async () => {
  const response = await request();
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("application/pdf");
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(response.headers.get("content-disposition")).toContain(
    "alljet-mro-os-42-p1.pdf",
  );
  expect(fake.audit).toHaveBeenCalledWith(
    "export",
    "session",
    "work_orders",
    id,
    "success",
    true,
  );
});
it("returns no PDF when access has been revoked while generating it", async () => {
  fake.session
    .mockResolvedValueOnce({ id: "session", device_id: "device" })
    .mockRejectedValueOnce(Error("UNAUTHORIZED"));
  const response = await request();
  expect(response.status).toBe(401);
  expect(response.headers.get("content-type")).toContain("json");
  expect(fake.audit).not.toHaveBeenCalledWith(
    "export",
    expect.anything(),
    expect.anything(),
    expect.anything(),
    "success",
    true,
  );
});
it("fails closed if required audit cannot be saved", async () => {
  fake.audit.mockImplementation(async (...args: unknown[]) => {
    if (args[0] === "export") throw Error("INTERNAL");
  });
  expect((await request()).status).toBe(500);
});
it("rejects ambiguous pages before querying related data", async () => {
  expect((await request("?page=1&page=2")).status).toBe(400);
  expect(fake.data).not.toHaveBeenCalled();
});
it("rejects an anonymous request before data access or PDF work", async () => {
  fake.session.mockRejectedValue(Error("UNAUTHORIZED"));
  expect((await request()).status).toBe(401);
  expect(fake.data).not.toHaveBeenCalled();
  expect(fake.pdf).not.toHaveBeenCalled();
});
