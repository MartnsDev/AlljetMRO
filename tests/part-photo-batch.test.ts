import { beforeEach, expect, it, vi } from "vitest";
import sharp from "sharp";
import { randomUUID, createHash } from "node:crypto";
import { operationHash } from "../src/lib/domain/security";
const fake = vi.hoisted(() => ({ db: vi.fn(), rpc: vi.fn() }));
vi.mock("../src/lib/server/auth", () => ({
  session: async () => ({
    id: "session",
    device_id: "device",
    mechanic_id: "actor",
  }),
  sameOrigin: vi.fn(),
  limit: vi.fn(),
}));
vi.mock("../src/lib/server/db", () => ({ db: fake.db, rpc: fake.rpc }));
vi.mock("../src/lib/server/part-tracking", () => ({
  requirePartTracking: vi.fn(),
}));
vi.mock("../src/lib/server/audit", () => ({ audit: vi.fn() }));
import { POST } from "../src/app/api/parts/update/route";
let paths: string[],
  removed: string[],
  saved: Record<string, unknown> | null,
  mode: string,
  bytes: Buffer,
  payload: {
    command: Record<string, unknown>;
    operation_id: string;
    confirmation_id: string;
  };
beforeEach(async () => {
  paths = [];
  removed = [];
  saved = null;
  mode = "success";
  vi.clearAllMocks();
  bytes = await sharp({
    create: { width: 20, height: 20, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  const meta = {
    document_id: randomUUID(),
    caption: "Peça",
    kind: "general",
    sha256: createHash("sha256").update(bytes).digest("hex"),
    mime_type: "image/png",
    size_bytes: bytes.length,
  };
  payload = {
    operation_id: randomUUID(),
    confirmation_id: randomUUID(),
    command: {
      action: "part_register",
      reason: "Cadastro isolado",
      data: {
        name: "Pitot",
        part_number: "PN",
        serial_number: "SN",
        initial_state: "stored",
        location_id: randomUUID(),
        condition: "pending",
        documentation: "pending",
        work_status: "not_informed",
        photos: [
          meta,
          { ...meta, document_id: randomUUID(), kind: "location" },
        ],
      },
    },
  };
  fake.db.mockImplementation(() => ({
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: () => q,
        is: () => q,
        gt: () => q,
        maybeSingle: async () => ({
          error: null,
          data:
            table === "operation_results"
              ? saved
              : {
                  id: payload.confirmation_id,
                  mechanic_id: mode === "actor" ? "other" : "actor",
                },
        }),
      };
      return q;
    },
    storage: {
      from: () => ({
        upload: async (path: string) => {
          paths.push(path);
          return {
            error:
              mode === "upload" && paths.length === 2
                ? Error("upload failure")
                : null,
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
    const result = { id: randomUUID(), version: 1, object_paths: [...paths] };
    saved = {
      session_id: "session",
      operation_hash: operationHash({
        operation_id: payload.operation_id,
        command: payload.command,
      }),
      result,
    };
    if (mode === "lost") throw Error("lost");
    return result;
  });
});
function request(bad = false) {
  const form = new FormData();
  form.set("payload", JSON.stringify(payload));
  for (let i = 0; i < 2; i++)
    form.set(
      "file" + i,
      new File(
        [Uint8Array.from(bad && i === 1 ? Buffer.from("invalid") : bytes)],
        "photo.png",
        {
          type: "image/png",
        },
      ),
    );
  return new Request("https://test.invalid/api/parts/update", {
    method: "POST",
    body: form,
  });
}
it("commits a complete batch with unique private paths and hides those paths in its response", async () => {
  const r = await POST(request());
  expect(r.status).toBe(200);
  expect(paths).toHaveLength(2);
  expect(new Set(paths).size).toBe(2);
  expect((await r.json()).data).not.toHaveProperty("object_paths");
  expect(removed).toEqual([]);
});
it("validates every image before uploading any file", async () => {
  expect((await POST(request(true))).status).toBe(400);
  expect(paths).toEqual([]);
  expect(fake.rpc).not.toHaveBeenCalled();
});
it("cleans up the batch if its second storage write fails", async () => {
  mode = "upload";
  expect((await POST(request())).status).toBe(500);
  expect(removed).toEqual(paths);
  expect(saved).toBeNull();
});
it("retains possibly committed files after a lost acknowledgment and retries without uploading duplicates", async () => {
  mode = "lost";
  expect((await POST(request())).status).toBe(503);
  expect(removed).toEqual([]);
  expect((await POST(request())).status).toBe(200);
  expect(paths).toHaveLength(2);
});
it("binds the entire batch to the authenticated actor", async () => {
  mode = "actor";
  expect((await POST(request())).status).toBe(403);
  expect(paths).toEqual([]);
});
