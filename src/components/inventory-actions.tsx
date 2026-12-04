"use client";
import { OperationForm } from "./operation-form";
import {
  inventoryItemState,
  type InventoryItem,
  type InventoryLot,
} from "@/lib/domain/inventory";
const fields = [
  {
    key: "counted",
    label: "Quantidade encontrada",
    type: "number",
    required: true,
  },
];
const hidden = ["id", "count_id", "lot_id", "lot_version", "version", "empty"];
export function InventoryCountAction({
  countId,
  lot,
}: {
  countId: string;
  lot: InventoryLot;
}) {
  return (
    <OperationForm
      title="Registrar contagem"
      description={`Lote ${lot.code} · P/N ${lot.part_number || "não informado"} · ${lot.manufacturer || "Fabricante não informado"}: informe a quantidade fisicamente encontrada. O saldo será conferido novamente no servidor.`}
      fields={fields}
      initial={{ counted: "" }}
      hiddenSummaryKeys={hidden}
      command={{
        action: "inventory_count",
        data: { count_id: countId, lot_id: lot.id, lot_version: lot.version },
      }}
    />
  );
}
export function InventoryItemActions({
  item,
  lot,
  count,
  locationActive,
}: {
  item: InventoryItem;
  lot: InventoryLot | null;
  count: { status: string; location_id: string; archived_at?: unknown };
  locationActive: boolean;
}) {
  const state = inventoryItemState(item, lot, count, locationActive);
  return (
    <div className="stack">
      {state.reasons.length > 0 && (
        <ul>
          {state.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
      {item.counted > item.expected && !item.reconciled && (
        <p className="notice">
          Uma sobra conciliada deixa condição e documentação pendentes de nova
          conferência.
        </p>
      )}
      <div className="record-actions">
        {state.canReconcile && (
          <OperationForm
            title="Conciliar divergência"
            description={`Lote ${lot!.code} · P/N ${lot!.part_number || "não informado"}: saldo ao contar ${item.expected}; encontrado ${item.counted}. A conciliação ajusta o saldo físico e preserva as reservas.`}
            hiddenSummaryKeys={hidden}
            command={{
              action: "inventory_reconcile",
              data: { id: item.id, version: item.version },
            }}
          />
        )}
        {state.canRecount && (
          <OperationForm
            title="Registrar recontagem"
            description={`Lote ${lot!.code} · P/N ${lot!.part_number || "não informado"}: faça nova contagem física. A contagem anterior permanece no histórico.`}
            fields={fields}
            initial={{ counted: "" }}
            hiddenSummaryKeys={hidden}
            command={{
              action: "inventory_recount",
              data: {
                id: item.id,
                version: item.version,
                lot_version: lot!.version,
              },
            }}
          />
        )}
      </div>
    </div>
  );
}
export function InventoryCloseAction({
  id,
  empty = false,
}: {
  id: string;
  empty?: boolean;
}) {
  return (
    <OperationForm
      title={empty ? "Encerrar sessão sem contagens" : "Encerrar inventário"}
      description={
        empty
          ? "Encerrar esta sessão vazia, sem ajustar qualquer saldo. O servidor confere que nenhuma contagem foi acrescentada."
          : "Concluir administrativamente os lotes contados nesta sessão. Isso não declara cobertura de todos os lotes do local."
      }
      variant="outline"
      hiddenSummaryKeys={hidden}
      command={{ action: "inventory_close", data: { id, empty } }}
    />
  );
}
