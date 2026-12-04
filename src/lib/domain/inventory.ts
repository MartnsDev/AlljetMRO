export type InventoryLot = {
  id: string;
  catalog_id: string;
  code: string;
  quantity: number;
  reserved: number;
  version: number;
  location_id: string;
  archived_at: string | null;
  part_number?: string;
  manufacturer?: string | null;
};
export type InventoryItem = {
  id: string;
  count_id: string;
  lot_id: string;
  expected: number;
  counted: number;
  reconciled: boolean;
  version: number;
  lot_version: number | null;
};
export function inventoryItemState(
  item: InventoryItem,
  lot: InventoryLot | null,
  session: { status: string; location_id: string; archived_at?: unknown },
  locationActive: boolean,
) {
  const reasons: string[] = [];
  const open = session.status === "open" && !session.archived_at;
  const target = Boolean(
    lot &&
    !lot.archived_at &&
    lot.location_id === session.location_id &&
    locationActive,
  );
  const lotValid = Boolean(
    lot &&
    Number.isFinite(lot.quantity) &&
    Number.isFinite(lot.reserved) &&
    lot.quantity >= 0 &&
    lot.reserved >= 0 &&
    lot.reserved <= lot.quantity,
  );
  const countedValid =
    Number.isFinite(item.counted) && item.counted >= 0 && item.counted <= 1e12;
  const stale =
    !lot ||
    item.lot_version === null ||
    item.lot_version !== lot.version ||
    item.expected !== lot.quantity;
  if (!open) reasons.push("Inventário encerrado.");
  if (item.reconciled) reasons.push("Contagem conciliada.");
  if (!target) reasons.push("Lote ou local indisponível para esta sessão.");
  if (!lotValid || !countedValid)
    reasons.push("Valores inválidos: confira a ficha.");
  if (!item.reconciled && stale)
    reasons.push(
      "O lote mudou ou a contagem antiga não possui referência de versão. Faça nova contagem física.",
    );
  if (lot && item.counted < lot.reserved)
    reasons.push(
      "Quantidade encontrada menor que o saldo reservado. Confira as reservas.",
    );
  return {
    stale,
    reasons,
    canRecount: open && !item.reconciled && target && lotValid,
    canReconcile:
      open &&
      !item.reconciled &&
      target &&
      lotValid &&
      countedValid &&
      !stale &&
      Boolean(lot && item.counted >= lot.reserved),
  };
}
export const inventoryPage = (raw: unknown) =>
  typeof raw === "string" && /^\d+$/.test(raw)
    ? Math.max(1, Math.min(10000, Number(raw)))
    : 1;
