"use client";
import Link from "next/link";
import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import type { ComponentRow } from "@/lib/server/components";
import type { Row } from "@/lib/server/queries";
import type { Installation } from "@/lib/domain/components";
import type { Field } from "@/lib/domain/resources";
import { dayKeySP } from "@/lib/utils";
import { OperationForm } from "./operation-form";
export function ComponentReplacement({
  unit,
  current,
  removalFields,
}: {
  unit: Row;
  current: Installation;
  removalFields: Field[];
}) {
  const router = useRouter();
  const [rows, setRows] = useState<ComponentRow[]>([]);
  const [selected, setSelected] = useState<ComponentRow>();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = useRef(0);
  async function search(next = 1) {
    const serial = ++run.current;
    setBusy(true);
    setError("");
    try {
      const r = await fetch(
        `/api/components/stock?${new URLSearchParams({ q, page: String(next) })}`,
      );
      const b = await r.json();
      if (!r.ok) throw Error(b.error);
      if (serial === run.current) {
        setRows(b.rows.filter((r: ComponentRow) => r.id !== unit.id));
        setCount(b.count);
        setPage(next);
      }
    } catch (e) {
      if (serial === run.current)
        setError(
          e instanceof Error
            ? e.message
            : "Não foi possível pesquisar o estoque.",
        );
    } finally {
      if (serial === run.current) setBusy(false);
    }
  }
  return (
    <details className="card">
      <summary>Substituir componente</summary>
      <div className="stack">
        <p>
          Componente atual: S/N {String(unit.serial_number)} · posição{" "}
          {current.position || "legada sem posição"}. Confira seus dados e as
          fotografias acima antes de registrar a remoção.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <label>
            Pesquisar nova unidade no estoque
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              maxLength={100}
              placeholder="Nome, P/N ou S/N"
            />
          </label>
          <button className="button outline" disabled={busy}>
            {busy ? "Pesquisando…" : "Buscar unidade disponível"}
          </button>
        </form>
        {error && <p role="alert">{error}</p>}
        {rows.length > 0 && (
          <label>
            Nova unidade
            <select
              value={selected?.id || ""}
              onChange={(e) =>
                setSelected(rows.find((r) => r.id === e.target.value))
              }
            >
              <option value="">Selecione…</option>
              {rows.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} · P/N {r.part_number} · S/N {r.serial_number} ·{" "}
                  {r.location}
                </option>
              ))}
            </select>
          </label>
        )}
        {count > 0 && (
          <p>
            {count} resultado(s) · página {page}{" "}
            {page > 1 && (
              <button
                className="button outline"
                onClick={() => void search(page - 1)}
                disabled={busy}
              >
                Anterior
              </button>
            )}{" "}
            {page * 25 < count && (
              <button
                className="button outline"
                onClick={() => void search(page + 1)}
                disabled={busy}
              >
                Próxima
              </button>
            )}
          </p>
        )}
        <Link href="/components/new" target="_blank" rel="noopener noreferrer">
          Cadastrar nova unidade e seus documentos / fotos
        </Link>
        {selected && (
          <>
            <p>
              Selecionada: {selected.name} · P/N {selected.part_number} · S/N{" "}
              {selected.serial_number}
            </p>
            <Link
              href={`/records/part_instances/${selected.id}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Conferir ficha e fotografias da nova unidade
            </Link>
            <OperationForm
              key={selected.id}
              title="Confirmar substituição do componente"
              fields={[
                ...removalFields,
                {
                  key: "installed_at",
                  label: "Data da nova instalação",
                  type: "date",
                  required: true,
                },
              ]}
              initial={{ removed_at: dayKeySP(), installed_at: dayKeySP() }}
              hiddenSummaryKeys={[
                "part_id",
                "version",
                "installation_id",
                "replacement_id",
                "replacement_version",
              ]}
              description={`Remover S/N ${String(unit.serial_number)} e instalar S/N ${selected.serial_number} na mesma posição. O histórico e as fotos anteriores serão preservados. Destino e condição serão registrados para a unidade removida.`}
              command={{
                action: "component_replace",
                data: {
                  part_id: unit.id,
                  version: unit.version,
                  installation_id: current.id,
                  replacement_id: selected.id,
                  replacement_version: selected.version,
                },
              }}
              onSuccess={() =>
                router.push(`/records/part_instances/${selected.id}#componente`)
              }
            />
          </>
        )}
        <p className="fine-print">
          A seleção mostra unidades armazenadas com condição e documentação
          conferidas. O servidor confere novamente a disponibilidade. Após a
          troca, registre as fotografias da nova instalação na ficha aberta.
        </p>
      </div>
    </details>
  );
}
