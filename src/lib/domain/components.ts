import { z } from "zod";
import type { Field } from "./resources";
const text = z.string().trim().max(5000).nullable().optional();
const id = z.uuid();
const optionalId = id.nullable().optional();
const version = z.number().int().positive();
const date = z.iso.date();
const base = { part_id: id, version };
export const componentProfile = z
  .object({
    name: text,
    description: text,
    internal_code: text,
    model: text,
    category: text,
    ata: text,
    system: text,
    subsystem: text,
    notes: text,
    hours: z.number().finite().min(0).max(1e9).nullable().optional(),
    cycles: z.number().int().min(0).max(1e9).nullable().optional(),
    expires_at: date.nullable().optional(),
    life_limit: text,
    evidence_document_id: optionalId,
  })
  .strict()
  .superRefine((p, ctx) => {
    if (
      [p.hours, p.cycles, p.expires_at, p.life_limit].some(
        (v) => v !== null && v !== undefined && v !== "",
      ) &&
      !p.evidence_document_id
    )
      ctx.addIssue({
        code: "custom",
        message:
          "Vincule o documento que comprova os dados técnicos informados.",
      });
  });
const installation = { installed_at: date, work_order_id: optionalId };
const removal = {
  installation_id: id,
  removed_at: date,
  destination_id: id,
  condition: z.enum(["pending", "unserviceable", "quarantine", "scrap"]),
  work_order_id: optionalId,
};
export const componentCommands: Record<string, z.ZodType> = {
  component_profile: z.object({ ...base, profile: componentProfile }).strict(),
  component_install: z
    .object({
      ...base,
      ...installation,
      aircraft_id: id,
      position: z
        .string()
        .trim()
        .min(1)
        .max(200)
        .regex(/^[^\p{Cc}\p{Cf}]+$/u),
    })
    .strict(),
  component_remove: z.object({ ...base, ...removal }).strict(),
  component_replace: z
    .object({
      ...base,
      ...removal,
      ...installation,
      replacement_id: id,
      replacement_version: version,
    })
    .strict()
    .refine(
      (d) => d.part_id !== d.replacement_id && d.installed_at >= d.removed_at,
      "Confira a unidade e as datas da substituição.",
    ),
  component_photo: z
    .object({
      ...base,
      installation_id: optionalId,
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
      size_bytes: z.number().int().positive().max(4194304),
    })
    .strict(),
  component_photo_edit: z
    .object({
      ...base,
      photo_id: id,
      photo_version: version,
      caption: z.string().trim().min(1).max(1000),
    })
    .strict(),
  component_main_photo: z.object({ ...base, photo_id: id }).strict(),
};
export const componentFields: Field[] = [
  ["name", "Nome", "text"],
  ["description", "Descrição", "textarea"],
  ["internal_code", "Código interno", "text"],
  ["model", "Modelo", "text"],
  ["category", "Categoria", "text"],
  ["ata", "Capítulo ATA", "text"],
  ["system", "Sistema", "text"],
  ["subsystem", "Subsistema", "text"],
  ["hours", "Horas comprovadas", "number"],
  ["cycles", "Ciclos comprovados", "number"],
  ["expires_at", "Validade comprovada", "date"],
  ["life_limit", "Vida útil / limites comprovados", "textarea"],
  [
    "evidence_document_id",
    "Documento comprobatório já vinculado à peça",
    "ref:documents",
  ],
  ["notes", "Observações", "textarea"],
].map(([key, label, type]) => ({ key, label, type, required: false }));
export type ComponentProfile = z.infer<typeof componentProfile>;
export type ComponentPhoto = {
  id: string;
  version: number;
  part_id: string;
  installation_id: string | null;
  caption: string;
  kind: string;
  created_at: string;
  mechanics: { name: string } | null;
  document_versions: { id: string; scan_status: string } | null;
};
export type Installation = {
  id: string;
  part_id: string;
  aircraft_id: string;
  position: string | null;
  created_at: string;
  installed_at: string | null;
  removed_at: string | null;
  closed_at: string | null;
  legacy: boolean;
  main_photo_id: string | null;
  installation_snapshot: Record<string, unknown>;
  removal_snapshot: unknown;
  removal_reason: string | null;
  removal_condition: string | null;
  work_order_id: string | null;
  removal_work_order_id: string | null;
  installed_by: string | null;
  installed_actor?: { name: string } | null;
  removed_actor?: { name: string } | null;
  removed_by: string | null;
};
