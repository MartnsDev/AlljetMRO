import { expect, it } from "vitest";
import sharp from "sharp";
import { parseCommand } from "../src/lib/domain/commands";
import { validateComponentImage } from "../src/lib/server/component-image";
const part = "00000000-0000-4000-8000-000000000001",
  other = "00000000-0000-4000-8000-000000000002";
const parse = (action: string, data: Record<string, unknown>) =>
  parseCommand({
    action,
    data: { part_id: part, version: 1, ...data },
    reason: "Registro de teste",
  });
it("allows optional metadata without invented hours or cycles", () => {
  expect(
    parse("component_profile", {
      profile: { name: "Pitot", ata: "34", hours: null, cycles: null },
    }).data?.profile,
  ).toMatchObject({ hours: null, cycles: null });
});
it.each([
  { hours: -1 },
  { cycles: 1.5 },
  { hours: Infinity },
  { hours: NaN },
  { hours: 5 },
  { expires_at: "2026-12-31" },
  { life_limit: "100 ciclos" },
  { admin: true },
])("rejects unsupported technical data %j", (profile) =>
  expect(() => parse("component_profile", { profile })).toThrow(),
);
it("accepts proved zero hours and cycles", () => {
  expect(() =>
    parse("component_profile", {
      profile: { hours: 0, cycles: 0, evidence_document_id: other },
    }),
  ).not.toThrow();
});
it("requires explicit replacement identity, version and dates", () => {
  const d = {
    installation_id: other,
    replacement_id: other,
    replacement_version: 1,
    removed_at: "2026-12-01",
    installed_at: "2026-12-02",
    destination_id: other,
    condition: "quarantine",
  };
  expect(() => parse("component_replace", d)).not.toThrow();
  expect(() =>
    parse("component_replace", { ...d, replacement_id: part }),
  ).toThrow();
  expect(() =>
    parse("component_replace", { ...d, installed_at: "2026-11-30" }),
  ).toThrow();
  expect(() =>
    parse("component_replace", { ...d, replacement_version: 0 }),
  ).toThrow();
});
it("rejects arbitrary object paths and forged scan verdicts", () => {
  const d = {
    installation_id: null,
    document_id: other,
    caption: "Plaqueta",
    kind: "plate",
    sha256: "a".repeat(64),
    mime_type: "image/jpeg",
    size_bytes: 100,
  };
  expect(() => parse("component_photo", d)).not.toThrow();
  for (const extra of [
    { object_path: "public/evil.jpg" },
    { scan_status: "clean" },
    { mime_type: "text/html" },
    { size_bytes: 4194305 },
    { caption: "" },
  ])
    expect(() => parse("component_photo", { ...d, ...extra })).toThrow();
});
it("fully decodes valid PNG and JPEG photos", async () => {
  for (const format of ["png", "jpeg"] as const) {
    const image = await sharp({
      create: { width: 40, height: 20, channels: 3, background: "white" },
    })
      [format]()
      .toBuffer();
    await expect(validateComponentImage(image)).resolves.toBeUndefined();
  }
});
it.each([
  Buffer.from("<script>alert(1)</script>"),
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  Buffer.from([255, 216, 255]),
  Buffer.alloc(0),
])("rejects malformed photo bytes %#", async (bytes) => {
  await expect(validateComponentImage(bytes)).rejects.toThrow(
    "INVALID_OPERATION",
  );
});
it("bounds decoded image dimensions", async () => {
  const image = await sharp({
    create: { width: 4000, height: 3000, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  await expect(validateComponentImage(image)).rejects.toThrow(
    "INVALID_OPERATION",
  );
});

it("rejects invisible format characters in an installation position", () => {
  expect(() =>
    parse("component_install", {
      aircraft_id: other,
      position: "PITOT\u200b",
      installed_at: "2026-12-06",
    }),
  ).toThrow();
});
