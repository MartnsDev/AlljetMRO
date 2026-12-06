import Link from "next/link";
import { componentData, componentsReady } from "@/lib/server/components";
import type { Row } from "@/lib/server/queries";
import type { Installation } from "@/lib/domain/components";
import { componentFields } from "@/lib/domain/components";
import { label } from "@/lib/domain/resources";
import { dateBR } from "@/lib/utils";
import { ComponentActions } from "./component-actions";
import { ComponentPhotoUpload } from "./component-photo-upload";
import { ComponentGallery } from "./component-gallery";
export function Episode({ episode: e }: { episode: Installation }) {
  const snap = e.installation_snapshot;
  const unit = snap.unit as Record<string, unknown> | undefined;
  const catalog = snap.catalog as Record<string, unknown> | undefined;
  const aircraft = snap.aircraft as Record<string, unknown> | undefined;
  return (
    <article className="component-episode">
      <h3>
        {e.closed_at
          ? "Instalação anterior / removida"
          : "Instalação registrada atual"}
      </h3>
      <Link href={`/records/part_instances/${e.part_id}`}>
        {String(catalog?.name || unit?.serial_number || "Componente")}
      </Link>
      <p>
        P/N {String(catalog?.part_number || "—")} · S/N{" "}
        {String(unit?.serial_number || "—")} ·{" "}
        {String(aircraft?.registration || "—")} ·{" "}
        {e.position || "Posição legada não informada"}
      </p>
      <p>
        Instalação: {e.installed_at || "data física desconhecida"} · Registro{" "}
        {dateBR(e.created_at)}
        {e.legacy ? " · Importado do registro legado" : ""}
      </p>
      <p>
        Responsável pela instalação:{" "}
        {e.installed_actor?.name || "não informado no registro legado"}
      </p>
      {e.closed_at && (
        <p>
          Responsável pela remoção: {e.removed_actor?.name || "não informado"}
        </p>
      )}
      {e.closed_at && (
        <p>
          Remoção: {e.removed_at || "data física desconhecida"} · Registrada{" "}
          {dateBR(e.closed_at)} · {e.removal_reason} ·{" "}
          {label(e.removal_condition)}
        </p>
      )}
      <p>
        {e.work_order_id && (
          <Link href={`/records/work_orders/${e.work_order_id}`}>
            OS da instalação
          </Link>
        )}{" "}
        {e.removal_work_order_id && (
          <Link href={`/records/work_orders/${e.removal_work_order_id}`}>
            OS da remoção
          </Link>
        )}
      </p>
      <Link
        href={`/components/positions?aircraft=${e.aircraft_id}&position=${encodeURIComponent(e.position || "")}`}
      >
        Histórico desta posição / comparar fotos
      </Link>
      <details>
        <summary>Dados originais da instalação e remoção</summary>
        <pre>
          {JSON.stringify(
            {
              instalacao: snap,
              remocao: e.removal_snapshot,
              responsavel_instalacao: e.installed_by,
              responsavel_remocao: e.removed_by,
            },
            null,
            2,
          )}
        </pre>
      </details>
    </article>
  );
}
export async function ComponentPanel({
  unit,
  page = 1,
  suggestedAircraft,
}: {
  unit: Row;
  page?: number;
  suggestedAircraft?: string;
}) {
  if (!(await componentsReady())) return null;
  const data = await componentData(unit.id, page);
  return (
    <section className="card stack" id="componente">
      <span className="eyebrow">COMPONENTE INDIVIDUAL</span>
      <h2>Identificação e rastreabilidade fotográfica</h2>
      <p>
        S/N {String(unit.serial_number)} · {label(unit.logistics)} ·{" "}
        {label(unit.condition)}.{" "}
        {unit.logistics === "stored" && unit.condition !== "serviceable"
          ? "Unidade sem liberação para instalação / retirada."
          : ""}
      </p>
      <dl className="detail-list">
        {Object.entries(data.profile)
          .filter(
            ([key, v]) =>
              v !== null &&
              !["id", "version", "created_at", "updated_at"].includes(key),
          )
          .map(([key, v]) => (
            <div key={key}>
              <dt>
                {componentFields.find((f) => f.key === key)?.label || key}
              </dt>
              <dd>
                {key === "evidence_document_id" ? (
                  <Link href={`/records/documents/${v}`}>
                    Abrir documento comprobatório
                  </Link>
                ) : (
                  String(v)
                )}
              </dd>
            </div>
          ))}
      </dl>
      <h3>Fotografias registradas</h3>
      <ComponentGallery
        photos={data.photos}
        partId={unit.id}
        version={unit.version}
        currentInstallation={data.current?.id}
        mainPhoto={data.current?.main_photo_id}
        editable
      />
      <ComponentPhotoUpload
        partId={unit.id}
        version={unit.version || 1}
        installationId={data.current?.id || null}
      />
      <ComponentActions
        unit={unit}
        profile={data.profile}
        current={data.current}
        suggestedAircraft={suggestedAircraft}
      />
      <h3>Linha do tempo de instalações</h3>
      {data.episodes.map((e) => (
        <Episode episode={e} key={e.id} />
      ))}
      {!data.episodes.length && (
        <p>
          Sem instalação registrada. A unidade continua no fluxo de estoque e
          movimentação.
        </p>
      )}
      <h3>Alterações, fotografias e documentos</h3>
      <ol className="timeline">
        {data.events.map((e) => (
          <li key={e.id}>
            <strong>
              {e.responsavel_declarado || "Responsável registrado"}
            </strong>
            <time>{dateBR(e.created_at)}</time>
            <p>
              {e.event_name} · {e.reason}
            </p>
            <details>
              <summary>Conferir registro e correções</summary>
              <pre>
                {JSON.stringify(
                  { antes: e.before_data, depois: e.after_data },
                  null,
                  2,
                )}
              </pre>
            </details>
          </li>
        ))}
      </ol>
      <nav className="pagination" aria-label="Histórico do componente">
        {data.page > 1 && (
          <Link href={`?history_page=${data.page - 1}#componente`}>
            Histórico anterior
          </Link>
        )}
        {(data.episodes.length === 25 ||
          data.photos.length === 25 ||
          data.events.length === 50) && (
          <Link href={`?history_page=${data.page + 1}#componente`}>
            Mais histórico e fotos
          </Link>
        )}
      </nav>
      <p className="fine-print">
        Até 25 instalações, 25 fotos e 50 eventos por página. Use o histórico da
        posição para comparar unidades anteriores. Etiquetas físicas devem
        seguir os procedimentos técnicos aplicáveis, sem interferir na operação
        ou identificação original.
      </p>
    </section>
  );
}
