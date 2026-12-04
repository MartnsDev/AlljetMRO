import { z } from "zod";
export const partIdentifier = z
  .string()
  .max(200, "Use até 200 caracteres no identificador.")
  .refine(
    (value) => !/[\p{Cc}\p{Cf}]/u.test(value),
    "O identificador contém caracteres de controle ou invisíveis.",
  )
  .transform((value) => value.trim())
  .pipe(z.string().min(1, "Informe o identificador."));
export function partIdentifierKey(value: string) {
  return value.trim().toLowerCase();
}
export type PartIdentity = {
  catalogs: {
    id: string;
    name: string;
    part_number: string;
    manufacturer: string | null;
    archived_at: string | null;
  }[];
  units: {
    id: string;
    catalog_id: string;
    serial_number: string;
    part_number: string;
    manufacturer: string | null;
    archived_at: string | null;
  }[];
};
export function readPartQuery(raw: {
  part_number?: unknown;
  serial_number?: unknown;
  catalog_id?: unknown;
}) {
  const optional = (value: unknown) =>
    value === undefined || value === "" ? "" : partIdentifier.parse(value);
  return {
    pn: optional(raw.part_number),
    sn: optional(raw.serial_number),
    catalogId:
      raw.catalog_id === undefined || raw.catalog_id === ""
        ? ""
        : z.uuid().parse(raw.catalog_id),
  };
}
