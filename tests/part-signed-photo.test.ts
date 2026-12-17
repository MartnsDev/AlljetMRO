import { beforeEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
const fake = vi.hoisted(() => ({
  db: vi.fn(),
  rpc: vi.fn(),
  session: vi.fn(),
}));
vi.mock("../src/lib/server/auth", () => ({
  session: fake.session,
  limit: vi.fn(),
}));
vi.mock("../src/lib/server/db", () => ({
  db: fake.db,
  rpc: fake.rpc,
  securityBoundaryReady: async () => true,
}));
vi.mock("../src/lib/server/audit", () => ({ audit: vi.fn() }));
import { GET } from "../src/app/api/documents/[id]/route";
const id = "00000000-0000-4000-8000-000000000001",
  bytes = Buffer.from("private photo"),
  path = id + "/" + "a".repeat(64) + "/" + "x".repeat(43);
let sign: ReturnType<typeof vi.fn>,
  get: ReturnType<typeof vi.fn>,
  status: string,
  url: string;
beforeEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.stubEnv("SUPABASE_URL", "https://photos.invalid");
  status = "clean";
  url =
    "https://photos.invalid/storage/v1/object/sign/operational-documents/" +
    path +
    "?token=private";
  fake.session
    .mockReset()
    .mockResolvedValue({ id: "session", device_id: "device" });
  sign = vi.fn(async () => ({ data: { signedUrl: url }, error: null }));
  fake.db.mockImplementation(() => ({
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        single: async () => ({
          data: {
            object_path: path,
            mime_type: "image/jpeg",
            size_bytes: bytes.length,
            sha256: createHash("sha256").update(bytes).digest("hex"),
            scan_status: status,
          },
          error: null,
        }),
      };
      return q;
    },
    storage: { from: () => ({ createSignedUrl: sign }) },
  }));
  get = vi.fn(async () => new Response(bytes));
  vi.stubGlobal("fetch", get);
});
async function photo() {
  return GET(
    new Request("https://app.invalid/api/documents/" + id + "?signed=1"),
    { params: Promise.resolve({ id }) },
  );
}
it("signs for 60 seconds, streams verified bytes and never returns the bearer URL", async () => {
  const result = await photo();
  expect(result.status).toBe(200);
  expect(sign).toHaveBeenCalledWith(path, 60);
  expect(fake.session).toHaveBeenCalledTimes(2);
  expect(await result.text()).toBe(bytes.toString());
  expect(result.headers.get("cache-control")).toContain("no-store");
  expect(result.headers.get("location")).toBeNull();
});
it("never signs a quarantined image", async () => {
  status = "pending";
  expect((await photo()).status).toBe(403);
  expect(sign).not.toHaveBeenCalled();
  expect(get).not.toHaveBeenCalled();
});
it("rejects a signed URL on another origin before making a network request", async () => {
  url =
    "https://attacker.invalid/storage/v1/object/sign/operational-documents/" +
    path;
  expect((await photo()).status).toBe(403);
  expect(get).not.toHaveBeenCalled();
});
it("honors session revocation while fetching storage bytes", async () => {
  fake.session
    .mockResolvedValueOnce({ id: "session", device_id: "device" })
    .mockRejectedValueOnce(Error("UNAUTHORIZED"));
  expect((await photo()).status).toBe(401);
});
it("bounds and verifies a malformed Storage response", async () => {
  get.mockResolvedValue(new Response(Buffer.alloc(bytes.length + 1)));
  expect((await photo()).status).toBe(403);
});
