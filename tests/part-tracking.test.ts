import { expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  partRegister,
  partLocationUpdate,
} from "../src/lib/domain/part-tracking";
const location = randomUUID(),
  part = randomUUID();
const photo = (kind: "general" | "location") => ({
  document_id: randomUUID(),
  kind,
  caption: "Foto de teste",
  sha256: "a".repeat(64),
  size_bytes: 100,
  mime_type: "image/jpeg",
});
const registration = () => ({
  name: "Pitot",
  part_number: "P/N-001",
  serial_number: "SN:001",
  condition: "pending",
  documentation: "pending",
  work_status: "not_informed",
  initial_state: "stored",
  location_id: location,
  photos: [photo("general"), photo("location")],
});
it("accepts a complete serialized piece without altering its technical identifiers", () => {
  const data = partRegister.parse(registration());
  expect(data.part_number).toBe("P/N-001");
  expect(data.serial_number).toBe("SN:001");
});
it.each([
  { photos: [] },
  { location_id: null },
  { photos: [photo("location")] },
  { photos: [photo("general")] },
  { name: "" },
  { work_status: "admin" },
  { scan_status: "clean" },
  { object_path: "public/photo" },
])("rejects incomplete or forged registration %j", (override) => {
  expect(() =>
    partRegister.parse({ ...registration(), ...override }),
  ).toThrow();
});
it("bounds a batch and each image and rejects repeated image identities", () => {
  const p = photo("general");
  for (const photos of [
    [p, p, photo("location")],
    [{ ...p, size_bytes: 1048577 }, photo("location")],
    Array.from({ length: 5 }, () => photo("location")),
  ])
    expect(() => partRegister.parse({ ...registration(), photos })).toThrow();
});
it("requires supported installation state and dates without exposing maintained pieces as installed", () => {
  const r = {
    ...registration(),
    initial_state: "installed",
    location_id: null,
    linked_aircraft_id: randomUUID(),
    position: "PITOT-L",
    installed_at: "2026-12-16",
    condition: "serviceable",
    documentation: "complete",
  };
  expect(() => partRegister.parse(r)).not.toThrow();
  expect(() =>
    partRegister.parse({ ...r, work_status: "in_maintenance" }),
  ).toThrow();
});
it("allows a metadata edit without new photographs but requires destination and removal details", () => {
  const r = registration();
  const d = {
    name: r.name,
    condition: r.condition,
    documentation: r.documentation,
    work_status: r.work_status,
    location_id: location,
    part_id: part,
    version: 1,
    photos: [],
  };
  expect(() => partLocationUpdate.parse(d)).not.toThrow();
  expect(() => partLocationUpdate.parse({ ...d, location_id: null })).toThrow();
  expect(() =>
    partLocationUpdate.parse({ ...d, installation_id: randomUUID() }),
  ).toThrow();
  expect(() =>
    partLocationUpdate.parse({
      ...d,
      installation_id: randomUUID(),
      removed_at: "2026-12-16",
    }),
  ).not.toThrow();
});
