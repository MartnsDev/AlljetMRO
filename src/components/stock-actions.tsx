"use client";
import { useState, type ComponentProps } from "react";
import Link from "next/link";
import { OperationForm as BaseOperationForm } from "./operation-form";
function OperationForm(props: ComponentProps<typeof BaseOperationForm>) {
  return (
    <BaseOperationForm
      {...props}
      hiddenSummaryKeys={[
        "lot_id",
        "reservation_id",
        "version",
        "kind",
        ...(props.command.data?.kind === "verify" ? ["quantity"] : []),
      ]}
    />
  );
}
import { stockAvailability, type StockContext } from "@/lib/domain/stock";
import type { Row } from "@/lib/server/queries";
import type { Field } from "@/lib/domain/resources";
const quantity: Field = {
  key: "quantity",
  label: "Quantidade",
  type: "number",
  required: true,
};
const trace: Field[] = [
  {
    key: "task_id",
    label: "Tarefa (se aplicável)",
    type: "ref:maintenance_tasks",
    required: false,
  },
  {
    key: "work_order_id",
    label: "Ordem de serviço (se aplicável)",
    type: "ref:work_orders",
    required: false,
  },
  {
    key: "aircraft_id",
    label: "Aeronave (se aplicável)",
    type: "ref:aircraft",
    required: false,
  },
];
const fmt = (n: number) =>
  n.toLocaleString("pt-BR", { maximumFractionDigits: 20 });
export function StockActions({
  lot,
  context,
}: {
  lot: Row;
  context: StockContext;
}) {
  const state = stockAvailability(
    {
      quantity: lot.quantity,
      reserved: lot.reserved,
      condition: lot.condition,
      documentation: lot.documentation,
      expires_at: lot.expires_at,
      archived_at: lot.archived_at,
    },
    context,
  );
  const [destination, setDestination] = useState("");
  const safe = state.valid && !lot.archived_at;
  const usable = safe && !state.blocks.length;
  return (
    <section
      className="card stack"
      aria-label="Saldo e operações do lote"
      style={{ overflowWrap: "anywhere" }}
    >
      <h2>Saldo e operações do lote</h2>
      <p>
        Físico: <strong>{fmt(state.physical)}</strong> · Reservado:{" "}
        <strong>{fmt(state.reserved)}</strong> · Disponível para uso:{" "}
        <strong>{fmt(state.available)}</strong>
      </p>
      {state.blocks.length > 0 && (
        <ul aria-label="Bloqueios do material">
          {state.blocks.map((block) => (
            <li key={block}>{block}</li>
          ))}
        </ul>
      )}
      <p className="fine-print">
        Entrada mantém o material pendente de conferência. A reserva preserva o
        saldo físico. Toda operação exige confirmação e revalidação no servidor.
      </p>
      <div className="record-actions">
        {safe && context.locationActive && context.catalogActive && (
          <OperationForm
            title="Registrar entrada"
            fields={[quantity]}
            command={{
              action: "stock",
              data: { lot_id: lot.id, kind: "receive" },
            }}
          />
        )}
        {usable && state.free > 0 && (
          <>
            <OperationForm
              title="Reservar material"
              fields={[quantity, ...trace]}
              command={{
                action: "stock",
                data: { lot_id: lot.id, kind: "reserve" },
              }}
            />
            <OperationForm
              title="Consumir saldo livre"
              fields={[quantity, ...trace]}
              command={{
                action: "stock",
                data: { lot_id: lot.id, kind: "consume" },
              }}
            />
            <OperationForm
              title="Transferir material"
              fields={[
                quantity,
                {
                  key: "destination_id",
                  label: "Local de destino",
                  type: "ref:locations",
                  activeOnly: true,
                  required: true,
                },
              ]}
              command={{
                action: "stock",
                data: { lot_id: lot.id, kind: "transfer" },
              }}
              onSuccess={(value) => {
                if (
                  value &&
                  typeof value === "object" &&
                  "destination_lot_id" in value &&
                  typeof value.destination_lot_id === "string" &&
                  /^[a-f0-9-]{36}$/i.test(value.destination_lot_id)
                )
                  setDestination(value.destination_lot_id);
              }}
            />
          </>
        )}
        {safe && context.locationActive && state.free > 0 && (
          <OperationForm
            title="Registrar descarte"
            variant="destructive"
            fields={[quantity]}
            command={{
              action: "stock",
              data: { lot_id: lot.id, kind: "discard" },
            }}
          />
        )}
        {safe && context.locationActive && context.catalogActive && (
          <OperationForm
            key={String(lot.version)}
            title="Conferir condição / documentação"
            variant="outline"
            fields={[
              {
                key: "condition",
                label: "Condição registrada",
                type: "select:pending,serviceable,unserviceable,quarantine,scrap",
                required: true,
              },
              {
                key: "documentation",
                label: "Documentação",
                type: "select:pending,complete",
                required: true,
              },
            ]}
            initial={{
              condition: lot.condition,
              documentation: lot.documentation,
            }}
            command={{
              action: "stock",
              data: {
                lot_id: lot.id,
                version: lot.version,
                kind: "verify",
                quantity: 1,
              },
            }}
          />
        )}
      </div>
      {destination && (
        <Link
          className="record-link"
          href={"/records/stock_lots/" + destination}
        >
          Ver lote no destino da transferência
        </Link>
      )}
      <h3>Reservas ativas deste lote</h3>
      {!context.reservations.length && <p>Nenhuma reserva ativa.</p>}
      {context.reservations.map((reservation) => (
        <article
          key={reservation.id}
          className="stack"
          aria-label={"Reserva: " + reservation.purpose}
        >
          <Link
            className="record-link"
            href={"/records/stock_reservations/" + reservation.id}
          >
            {reservation.purpose} · {fmt(reservation.quantity)}
          </Link>
          {safe && (
            <div className="record-actions">
              <OperationForm
                title="Liberar esta reserva"
                description={`Liberar a reserva de ${fmt(reservation.quantity)}. O saldo físico será preservado.`}
                variant="outline"
                command={{
                  action: "stock",
                  data: {
                    lot_id: lot.id,
                    kind: "release",
                    quantity: reservation.quantity,
                    reservation_id: reservation.id,
                  },
                }}
              />
              {usable && (
                <OperationForm
                  title="Consumir esta reserva"
                  description={`Consumir integralmente esta reserva de ${fmt(reservation.quantity)}.`}
                  fields={trace}
                  command={{
                    action: "stock",
                    data: {
                      lot_id: lot.id,
                      kind: "consume_reserved",
                      quantity: reservation.quantity,
                      reservation_id: reservation.id,
                    },
                  }}
                />
              )}
            </div>
          )}
        </article>
      ))}
      {context.reservationsTruncated && (
        <p>
          Exibindo as 200 reservas ativas mais antigas. Após concluir uma
          reserva, atualize a ficha para ver as seguintes.
        </p>
      )}
    </section>
  );
}
