import { beforeEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { operationHash } from "../src/lib/domain/security";
const fake = vi.hoisted(() => ({ db: vi.fn(), rpc: vi.fn() }));
vi.mock("../src/lib/server/auth", () => ({
  session: async () => ({ id: "session", device_id: "device" }),
  sameOrigin: vi.fn(),
  limit: vi.fn(),
}));
vi.mock("../src/lib/server/db", () => ({
  db: fake.db,
  rpc: fake.rpc,
  securityBoundaryReady: async () => true,
}));
vi.mock("../src/lib/server/audit", () => ({ audit: vi.fn() }));
import { POST } from "../src/app/api/documents/upload/route";
const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const command = {
  action: "document_version",
  data: {
    document_id: "00000000-0000-4000-8000-000000000001",
    sha256: createHash("sha256").update(bytes).digest("hex"),
    mime_type: "image/png",
    size_bytes: bytes.length,
  },
  reason: "Test private upload",
};
const payload = {
  command,
  operation_id: "00000000-0000-4000-8000-000000000002",
  confirmation_id: "00000000-0000-4000-8000-000000000003",
};
let saved = false,
  mode = "success";
let paths: string[], removed: string[];
function request() {
  const form = new FormData();
  form.set("file", new File([bytes], "test.png", { type: "image/png" }));
  form.set("payload", JSON.stringify(payload));
  return new Request("https://test.invalid/api/documents/upload", {
    method: "POST",
    body: form,
  });
}
beforeEach(() => {
  saved = false;
  mode = "success";
  paths = [];
  removed = [];
  vi.clearAllMocks();
  fake.db.mockImplementation(() => ({
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        is: () => query,
        gt: () => query,
        maybeSingle: async () => ({
          error: null,
          data:
            table === "operation_results"
              ? saved
                ? {
                    session_id: "session",
                    operation_hash: operationHash({
                      operation_id: payload.operation_id,
                      command,
                    }),
                  }
                : null
              : table === "documents"
                ? { id: command.data.document_id, archived_at: null }
                : { id: payload.confirmation_id },
        }),
      };
      return query;
    },
    storage: {
      from: () => ({
        upload: async (path: string) => {
          paths.push(path);
          return {
            error: mode === "upload-failed" ? Error("storage failed") : null,
          };
        },
        remove: async (p: string[]) => {
          removed.push(...p);
          return { error: null };
        },
      }),
    },
  }));
  fake.rpc.mockImplementation(async (name: string) => {
    if (name !== "run_operation") return {};
    saved = true;
    if (mode === "lost") throw Error("lost reply");
    if (mode === "bad-reply") return {};
    return { object_path: paths.at(-1) };
  });
});
it("retains a committed file after a lost acknowledgement and acknowledges the same operation on retry", async () => {
  mode = "lost";
  expect((await POST(request())).status).toBe(503);
  expect(removed).toEqual([]);
  expect(saved).toBe(true);
  expect((await POST(request())).status).toBe(200);
  expect(paths).toHaveLength(1);
  expect(removed).toEqual([]);
});
it("cleans up a failed upload before attempting its database operation", async () => {
  mode = "upload-failed";
  expect((await POST(request())).status).toBe(500);
  expect(saved).toBe(false);
  expect(removed).toEqual(paths);
  expect(paths).toHaveLength(1);
});
it("keeps the acknowledged committed object", async () => {
  expect((await POST(request())).status).toBe(200);
  expect(paths).toHaveLength(1);
  expect(removed).toEqual([]);
});
it("never deletes potentially committed bytes on a malformed acknowledgement", async () => {
  mode = "bad-reply";
  expect((await POST(request())).status).toBe(503);
  expect(saved).toBe(true);
  expect(removed).toEqual([]);
});
