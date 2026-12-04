import { dayKeySP } from "../utils";
export type StockContext = {
  locationActive: boolean;
  catalogActive: boolean;
  reservations: { id: string; quantity: number; purpose: string }[];
  reservationsTruncated: boolean;
};
export function stockAvailability(
  lot: {
    quantity: unknown;
    reserved: unknown;
    condition: unknown;
    documentation: unknown;
    expires_at: unknown;
    archived_at?: unknown;
  },
  context: Pick<StockContext, "locationActive" | "catalogActive">,
  day = dayKeySP(),
) {
  const physical = Number(lot.quantity),
    reserved = Number(lot.reserved);
  const valid =
    Number.isFinite(physical) &&
    Number.isFinite(reserved) &&
    physical >= 0 &&
    reserved >= 0 &&
    reserved <= physical;
  const blocks: string[] = [];
  if (!valid) blocks.push("Saldo inválido: solicite conferência.");
  if (lot.archived_at) blocks.push("Lote arquivado.");
  if (!context.locationActive)
    blocks.push("Local de guarda inativo ou arquivado.");
  if (!context.catalogActive) blocks.push("Item do catálogo arquivado.");
  if (lot.condition !== "serviceable")
    blocks.push("Condição registrada não liberada.");
  if (lot.documentation !== "complete") blocks.push("Documentação pendente.");
  if (lot.expires_at && String(lot.expires_at) < day)
    blocks.push("Validade vencida.");
  return {
    physical,
    reserved,
    valid,
    free: valid ? physical - reserved : 0,
    available: blocks.length ? 0 : physical - reserved,
    blocks,
  };
}
