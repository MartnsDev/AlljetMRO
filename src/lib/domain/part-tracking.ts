import { z } from "zod";
import { componentProfile } from "./components";
import { partIdentifier } from "./part-identity";
const id = z.uuid();
const optionalId = id.nullable().optional();
export const partPhoto = z
  .object({
    document_id: id,
    caption: z.string().trim().min(1).max(1000),
    kind: z.enum([
      "general",
      "identification",
      "plate",
      "serial",
      "location",
      "detail",
    ]),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    mime_type: z.enum(["image/jpeg", "image/png"]),
    size_bytes: z.number().int().positive().max(1048576),
  })
  .strict();
const fields = {
  location_detail: z.string().trim().max(1000).nullable().optional(),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).nullable().optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
  condition: z.enum([
    "pending",
    "serviceable",
    "unserviceable",
    "quarantine",
    "scrap",
  ]),
  documentation: z.enum(["pending", "complete"]),
  work_status: z.enum(["not_informed", "in_maintenance", "in_inspection"]),
  linked_aircraft_id: optionalId,
  responsible_mechanic_id: optionalId,
  work_order_id: optionalId,
  location_id: optionalId,
  profile: componentProfile.optional(),
  photos: z.array(partPhoto).max(4),
};
export const partRegister = z
  .object({
    ...fields,
    part_number: partIdentifier,
    serial_number: partIdentifier,
    manufacturer: z.string().trim().max(200).nullable().optional(),
    initial_state: z.enum(["stored", "installed"]),
    position: z.string().trim().min(1).max(200).nullable().optional(),
    installed_at: z.iso.date().nullable().optional(),
  })
  .strict()
  .superRefine((d, ctx) => {
    if (
      !d.photos.some((p) => p.kind === "location") ||
      !d.photos.some((p) => p.kind !== "location")
    )
      ctx.addIssue({
        code: "custom",
        message: "Inclua uma foto da peça e uma da localização.",
      });
    if (d.initial_state === "stored" && !d.location_id)
      ctx.addIssue({
        code: "custom",
        message: "Escolha a localização completa da peça.",
      });
    if (
      d.initial_state === "installed" &&
      (!d.linked_aircraft_id ||
        !d.position ||
        !d.installed_at ||
        d.location_id ||
        d.condition !== "serviceable" ||
        d.documentation !== "complete" ||
        d.work_status !== "not_informed")
    )
      ctx.addIssue({
        code: "custom",
        message:
          "Confira aeronave, posição, data, condição e documentação da instalação.",
      });
    if (new Set(d.photos.map((p) => p.document_id)).size !== d.photos.length)
      ctx.addIssue({
        code: "custom",
        message: "Fotografias duplicadas no envio.",
      });
  });
export const partLocationUpdate = z
  .object({
    ...fields,
    part_id: id,
    version: z.number().int().positive(),
    installation_id: optionalId,
    removed_at: z.iso.date().nullable().optional(),
  })
  .strict()
  .superRefine((d, ctx) => {
    if (!d.location_id)
      ctx.addIssue({ code: "custom", message: "Escolha a nova localização." });
    if (d.installation_id && (!d.removed_at || d.condition === "serviceable"))
      ctx.addIssue({
        code: "custom",
        message:
          "Informe a data da remoção e a condição sem liberação automática.",
      });
    if (new Set(d.photos.map((p) => p.document_id)).size !== d.photos.length)
      ctx.addIssue({
        code: "custom",
        message: "Fotografias duplicadas no envio.",
      });
  });
export type PartPhotoManifest = z.infer<typeof partPhoto>;
export type TrackedSnapshot = {
  unit: Record<string, unknown>;
  catalog: Record<string, unknown>;
  profile: Record<string, unknown>;
  location: {
    label: string;
    path: { id: string; name: string; code: string; kind: string }[];
    aircraft_registration?: string;
    position?: string;
    logistics?: string;
  };
  responsible_name?: string;
  linked_registration?: string;
  photos: {
    id: string;
    document_version_id: string;
    caption: string;
    kind: string;
    created_at: string;
    location_key?: string;
    location?: { label?: string };
  }[];
  documents: {
    id: string;
    name: string;
    category: string;
    expires_at?: string;
  }[];
};
export type PartRevision = {
  revision: number;
  first_revision?: number;
  created_at: string;
  actor: string | null;
  reason: string;
  source?: string;
  changed_fields?: string[];
  before_location?: TrackedSnapshot["location"];
  after_location?: TrackedSnapshot["location"];
};
export type PartRevisionDetail = PartRevision & {
  before: TrackedSnapshot | null;
  after: TrackedSnapshot;
};
