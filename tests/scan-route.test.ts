import { beforeEach, expect, it, vi } from "vitest";
const fake = vi.hoisted(() => ({
  session: vi.fn(),
  limit: vi.fn(),
  resolve: vi.fn(),
}));
vi.mock("../src/lib/server/auth", () => ({
  session: fake.session,
  limit: fake.limit,
}));
vi.mock("../src/lib/server/scan", () => ({ resolveScan: fake.resolve }));
vi.mock("../src/lib/server/audit", () => ({ audit: vi.fn() }));
import { GET } from "../src/app/api/scan/route";
beforeEach(() => {
  vi.clearAllMocks();
  fake.session
    .mockReset()
    .mockResolvedValue({ id: "session", device_id: "device" });
  fake.resolve.mockReset().mockResolvedValue({ matches: [], truncated: false });
  fake.limit.mockReset().mockResolvedValue(undefined);
});
const req = (value = "0000123") =>
  new Request(
    "https://hangar.invalid/api/scan?code=" + encodeURIComponent(value),
  );
it("requires authentication before querying the database", async () => {
  fake.session.mockRejectedValue(Error("UNAUTHORIZED"));
  expect((await GET(req())).status).toBe(401);
  expect(fake.resolve).not.toHaveBeenCalled();
});
it("rejects excessive, external and repeated parameters without database access", async () => {
  for (const value of [
    "x".repeat(501),
    "https://foreign.invalid/records/tools/00000000-0000-4000-8000-000000000001",
  ]) {
    expect((await GET(req(value))).status).toBe(400);
  }
  expect(
    (await GET(new Request("https://hangar.invalid/api/scan?code=A&code=B")))
      .status,
  ).toBe(400);
  expect(fake.resolve).not.toHaveBeenCalled();
});
it("returns an explicit no-match without a fuzzy association and forbids caching", async () => {
  const r = await GET(req());
  expect(r.status).toBe(200);
  expect(await r.json()).toEqual({ matches: [], truncated: false });
  expect(r.headers.get("cache-control")).toContain("no-store");
  expect(fake.limit).toHaveBeenCalledWith("scan", "device");
});
it("does not claim a missing label when the database is unavailable", async () => {
  fake.resolve.mockRejectedValue(Error("SCAN_UNAVAILABLE"));
  const r = await GET(req());
  expect(r.status).toBe(503);
  expect((await r.json()).error).toContain("consultar os registros");
});
it("stops repeated attempts before querying records", async () => {
  fake.limit.mockRejectedValue(Error("RATE_LIMIT"));
  expect((await GET(req())).status).toBe(429);
  expect(fake.resolve).not.toHaveBeenCalled();
});
