import Link from "next/link";
import {
  InventoryCountAction,
  InventoryItemActions,
  InventoryCloseAction,
} from "./inventory-actions";
import { inventoryContext, inventoryItemContext } from "@/lib/server/inventory";
import type { InventoryItem } from "@/lib/domain/inventory";
import type { Row } from "@/lib/server/queries";
const fmt = (value: number) =>
  value.toLocaleString("pt-BR", { maximumSignificantDigits: 21 });
const unavailable = (
  <p className="notice" role="status">
    A atualização de segurança do inventário ainda não está disponível neste
    ambiente.
  </p>
);
export async function InventoryPanel({
  count,
  query,
}: {
  count: Row;
  query: { lots_page?: unknown; items_page?: unknown };
}) {
  const context = await inventoryContext(count, query);
  if (!context.available) return unavailable;
  const open = count.status === "open" && !count.archived_at;
  const pagination = (
    key: "lots_page" | "items_page",
    page: number,
    total: number,
  ) => (
    <nav
      className="pagination"
      aria-label={
        key === "lots_page" ? "Páginas dos lotes" : "Páginas das contagens"
      }
    >
      <span>
        Página {page} de {Math.max(1, Math.ceil(total / 25))}
      </span>
      <div>
        {page > 1 && (
          <Link
            href={
              "?" +
              new URLSearchParams({
                lots_page: String(context.lotsPage),
                items_page: String(context.itemsPage),
                [key]: String(page - 1),
              })
            }
          >
            Anterior
          </Link>
        )}
        {page * 25 < total && (
          <Link
            href={
              "?" +
              new URLSearchParams({
                lots_page: String(context.lotsPage),
                items_page: String(context.itemsPage),
                [key]: String(page + 1),
              })
            }
          >
            Próxima
          </Link>
        )}
      </div>
    </nav>
  );
  return (
    <section
      className="card stack"
      aria-label="Conferência do inventário"
      style={{ overflowWrap: "anywhere" }}
    >
      <h2>Conferência do inventário</h2>
      <p>
        Esta sessão registra os lotes escolhidos no local. Seu encerramento não
        declara contagem de todo o local.
      </p>
      <p>
        Contagens registradas: <strong>{context.totalItems}</strong> ·
        Pendentes: <strong>{context.pending}</strong>.
      </p>
      {open && context.pending === 0 && (
        <InventoryCloseAction id={count.id} empty={context.totalItems === 0} />
      )}
      {open && context.totalItems === 0 && (
        <p>Registre ao menos uma contagem para iniciar a conferência.</p>
      )}
      {!open && (
        <p role="status">
          Inventário encerrado. Consulte as contagens e o histórico; novas
          contagens exigem outra sessão.
        </p>
      )}
      {open && !context.locationActive && (
        <p className="notice">
          O local está inativo ou arquivado. Confira o cadastro antes de
          continuar.
        </p>
      )}
      <h3>Contagens desta sessão</h3>
      {context.items.map((item) => {
        const lot =
          context.allLots.find((lot) => lot.id === item.lot_id) ?? null;
        return (
          <article
            key={item.id}
            className="card stack"
            aria-label={"Contagem: " + (lot?.code ?? "lote indisponível")}
          >
            <Link
              className="record-link"
              href={"/records/physical_count_items/" + item.id}
            >
              Lote {lot?.code ?? "indisponível"}
            </Link>
            {lot && (
              <p>
                P/N {lot.part_number || "não informado"} ·{" "}
                {lot.manufacturer || "Fabricante não informado"}
              </p>
            )}
            <p>
              Saldo ao contar: <strong>{fmt(item.expected)}</strong> ·
              Encontrado: <strong>{fmt(item.counted)}</strong>
              {lot && (
                <>
                  {" "}
                  · Reservado agora: <strong>{fmt(lot.reserved)}</strong>
                </>
              )}
            </p>
            {lot && (
              <Link href={"/records/stock_lots/" + lot.id}>
                Ver ficha do lote
              </Link>
            )}
            <InventoryItemActions
              key={item.id + ":" + item.version + ":" + lot?.version}
              item={item}
              lot={lot}
              count={{
                status: String(count.status),
                location_id: String(count.location_id),
                archived_at: count.archived_at,
              }}
              locationActive={context.locationActive}
            />
          </article>
        );
      })}
      {pagination("items_page", context.itemsPage, context.totalItems)}
      {open && (
        <>
          <h3>Lotes disponíveis no local</h3>
          <p className="fine-print">
            Informe a quantidade encontrada fisicamente, inclusive zero.
            Registrar a contagem ainda não altera o estoque.
          </p>
          {context.lots.map((lot) => (
            <article
              key={lot.id}
              className="card stack"
              aria-label={"Lote para contagem: " + lot.code}
            >
              <Link href={"/records/stock_lots/" + lot.id}>
                {lot.code} · P/N {lot.part_number ?? "não informado"} ·{" "}
                {lot.manufacturer || "Fabricante não informado"}
              </Link>
              <p>
                Saldo registrado agora: <strong>{fmt(lot.quantity)}</strong> ·
                Reservado: <strong>{fmt(lot.reserved)}</strong>.
              </p>
              {context.countedLotIds.includes(lot.id) ? (
                <p>
                  Este lote já possui contagem nesta sessão. Consulte as
                  contagens acima para revisar ou conciliar.
                </p>
              ) : (
                context.locationActive && (
                  <InventoryCountAction
                    key={lot.id + ":" + lot.version}
                    countId={count.id}
                    lot={lot}
                  />
                )
              )}
            </article>
          ))}
          {pagination("lots_page", context.lotsPage, context.totalLots)}
        </>
      )}
    </section>
  );
}
export async function InventoryItemPanel({ item }: { item: Row }) {
  const context = await inventoryItemContext(item);
  if (!context.available) return unavailable;
  return (
    <section className="card stack" aria-label="Revisão da contagem">
      <Link href={"/records/physical_counts/" + context.count.id}>
        Ver inventário desta contagem
      </Link>
      <InventoryItemActions
        key={item.id + ":" + item.version + ":" + context.lot?.version}
        item={item as unknown as InventoryItem}
        lot={context.lot}
        count={context.count}
        locationActive={context.locationActive}
      />
    </section>
  );
}
