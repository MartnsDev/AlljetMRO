import { PartTrackingTabs } from "./part-tracking-tabs";
import { TrackedPhotoViewer } from "./tracked-photo-viewer";
import Link from "next/link";
import { db } from "@/lib/server/db";
import {
  trackingData,
  photoStatuses,
  findTrackedParts,
} from "@/lib/server/part-tracking";
import { label } from "@/lib/domain/resources";
import { dateBR } from "@/lib/utils";
import type { TrackedSnapshot } from "@/lib/domain/part-tracking";
import { PartEditor } from "./part-editor";
export function TrackingPhoto({
  id,
  status,
  title,
  date,
}: {
  id?: string | null;
  status?: string | null;
  title: string;
  date?: string | null;
}) {
  return (
    <figure style={{ margin: 0 }}>
      <figcaption>
        <strong>{title}</strong>
        {date && <p>{dateBR(date)}</p>}
      </figcaption>
      {id && status === "clean" ? (
        <TrackedPhotoViewer id={id} title={title} />
      ) : (
        <p className="notice">
          {status === "rejected"
            ? "Fotografia bloqueada"
            : status
              ? "Fotografia aguardando verificação"
              : "Sem fotografia registrada para esta localização / situação"}
        </p>
      )}
    </figure>
  );
}
export async function TrackedPartResults({
  q,
  page,
}: {
  q: string;
  page: number;
}) {
  const data = await findTrackedParts(q, page);
  return (
    <section className="card stack">
      <div className="section-heading">
        <h2>Peças individuais ({data.count})</h2>
        <Link className="button" href="/parts/new">
          Cadastrar peça com fotos
        </Link>
      </div>
      {!data.rows.length && <p>Nenhuma peça encontrada.</p>}
      {data.rows.map((r) => (
        <article key={r.id} className="card stack">
          <Link href={`/records/part_instances/${r.id}`}>
            <h3>{r.name}</h3>
          </Link>
          <p>
            P/N {r.part_number} · S/N {r.serial_number}
          </p>
          <p>
            {label(r.condition)} · {label(r.logistics)} · {label(r.work_status)}
          </p>
          <strong>{r.location || "Local não informado"}</strong>
          <p>
            {r.registration || r.linked_registration} {r.position}
          </p>
          <div className="detail-grid">
            <TrackingPhoto
              id={r.photo_version_id}
              status={r.photo_status}
              date={r.photo_created_at}
              title="Foto mais recente da peça"
            />
            <TrackingPhoto
              id={r.location_photo_version_id}
              status={r.location_photo_status}
              date={r.location_photo_created_at}
              title="Foto da localização atual"
            />
          </div>
          <p>
            Atualizado em {dateBR(r.last_updated_at || r.created_at)} ·{" "}
            {r.last_actor_name || "Registro existente"}
          </p>
        </article>
      ))}
      <div className="pagination">
        {page > 1 && (
          <Link href={`?q=${encodeURIComponent(q)}&page=${page - 1}`}>
            Anterior
          </Link>
        )}
        <span>Página {page} · até 25 peças</span>
        {page * 25 < data.count && (
          <Link href={`?q=${encodeURIComponent(q)}&page=${page + 1}`}>
            Próxima
          </Link>
        )}
      </div>
    </section>
  );
}
function flat(
  value: unknown,
  prefix = "",
  result: Record<string, string> = {},
) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, v] of Object.entries(value)) {
      if (
        [
          "id",
          "catalog_id",
          "location_id",
          "aircraft_id",
          "linked_aircraft_id",
          "responsible_mechanic_id",
          "owner_id",
          "version",
          "location_key",
          "object_path",
          "created_at",
          "updated_at",
          "path",
        ].includes(key)
      )
        continue;
      flat(v, prefix ? prefix + "." + key : key, result);
    }
  } else
    result[prefix] =
      value === null || value === undefined
        ? "—"
        : typeof value === "object"
          ? JSON.stringify(value)
          : label(value);
  return result;
}
async function RevisionPhotos({
  snapshot,
  page,
  href,
}: {
  snapshot: TrackedSnapshot | null;
  page: number;
  href: (page: number) => string;
}) {
  const photos = snapshot?.photos || [],
    visible = photos.slice((page - 1) * 25, page * 25),
    statuses = await photoStatuses(visible.map((p) => p.document_version_id));
  return (
    <div className="stack">
      {visible.map((p) => (
        <figure key={p.id}>
          <TrackingPhoto
            id={p.document_version_id}
            status={statuses[p.document_version_id]}
            date={p.created_at}
            title={p.caption}
          />
          <figcaption>
            {p.kind === "location" ? "Localização" : "Peça"} ·{" "}
            {p.location?.label || "Local histórico não informado"}
          </figcaption>
        </figure>
      ))}
      {photos.length > 25 && (
        <div className="pagination">
          {page > 1 && <Link href={href(page - 1)}>Fotos anteriores</Link>}
          <span>Página de fotos {page}</span>
          {page * 25 < photos.length && (
            <Link href={href(page + 1)}>Mais fotos desta versão</Link>
          )}
        </div>
      )}
    </div>
  );
}
export async function PartTrackingPanel({
  id,
  historyPage = 1,
  revision,
  photoPage = 1,
}: {
  id: string;
  historyPage?: number;
  revision?: number;
  photoPage?: number;
}) {
  const { snapshot, history, detail } = await trackingData(
      id,
      historyPage,
      revision,
    ),
    { data: episode, error } = await db()
      .from("component_installations")
      .select("id")
      .eq("part_id", id)
      .is("closed_at", null)
      .maybeSingle();
  if (error) throw error;
  const photos = snapshot.photos,
    piece = photos.find((p) => p.kind !== "location"),
    place = photos.find(
      (p) =>
        p.kind === "location" &&
        p.location_key === snapshot.unit.location_key &&
        p.location?.label === snapshot.location.label,
    ),
    statuses = await photoStatuses(
      [piece?.document_version_id, place?.document_version_id].filter(
        (v): v is string => Boolean(v),
      ),
    );
  const base = "/records/part_instances/" + id,
    link = (page: number, rev = revision, pp = 1) =>
      base +
      "?" +
      new URLSearchParams({
        part_history_page: String(page),
        ...(rev ? { part_revision: String(rev) } : {}),
        part_photo_page: String(pp),
      }) +
      "#rastreabilidade";
  const before = flat(detail?.before || {}),
    after = flat(detail?.after || {}),
    keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
      (k) => before[k] !== after[k],
    );
  const names: Record<string, string> = {
    name: "Nome",
    description: "Descrição",
    part_number: "Part Number",
    serial_number: "Serial Number",
    condition: "Condição",
    documentation: "Documentação",
    logistics: "Situação",
    work_status: "Trabalho",
    notes: "Observações",
    label: "Localização",
    responsible_name: "Responsável",
    linked_registration: "Aeronave vinculada",
    photos: "Fotografias",
    documents: "Documentos",
  };
  return (
    <section className="card stack" id="rastreabilidade">
      <PartTrackingTabs
        initialHistory={Boolean(revision) || historyPage > 1}
        current={
          <>
            <div className="section-heading">
              <div>
                <span className="eyebrow">LOCALIZAÇÃO E FOTOS ATUAIS</span>
                <h2>
                  {String(snapshot.profile.name || snapshot.catalog.name)}
                </h2>
              </div>
              <PartEditor
                key={String(snapshot.unit.version)}
                snapshot={snapshot}
                installationId={episode?.id}
              />
            </div>
            <p>
              P/N {String(snapshot.catalog.part_number)} · S/N{" "}
              {String(snapshot.unit.serial_number)}
            </p>
            <strong>{snapshot.location.label}</strong>
            <p>
              {snapshot.location.aircraft_registration}{" "}
              {snapshot.location.position}
            </p>
            <p>
              {label(snapshot.unit.condition)} ·{" "}
              {label(snapshot.unit.logistics)} ·{" "}
              {label(snapshot.unit.work_status)}
            </p>
            <p>
              Aeronave vinculada: {snapshot.linked_registration || "—"} ·
              Responsável: {snapshot.responsible_name || "Não informado"}
            </p>
            <div className="detail-grid">
              <TrackingPhoto
                id={piece?.document_version_id}
                status={piece && statuses[piece.document_version_id]}
                title="Foto mais recente da peça"
                date={piece?.created_at}
              />
              <TrackingPhoto
                id={place?.document_version_id}
                status={place && statuses[place.document_version_id]}
                title="Foto da localização atual"
                date={place?.created_at}
              />
            </div>
          </>
        }
        history={
          <>
            <h3>Histórico completo · {history.count} alterações</h3>
            <p>
              Versões preservadas. A identificação do usuário não substitui uma
              assinatura técnica oficial.
            </p>
            <ol className="timeline">
              {history.rows.map((r) => (
                <li key={r.revision}>
                  <strong>{r.actor || "Estado inicial existente"}</strong>
                  <time>{dateBR(r.created_at)}</time>
                  <p>{r.reason}</p>
                  <p>
                    {r.before_location?.label || "Cadastro inicial"} →{" "}
                    {r.after_location?.label}
                  </p>
                  <Link href={link(historyPage, r.revision)}>
                    Abrir versão {r.revision} e comparar
                  </Link>
                </li>
              ))}
            </ol>
            <div className="pagination">
              {historyPage > 1 && (
                <Link href={link(historyPage - 1, 0)}>
                  Alterações mais recentes
                </Link>
              )}
              <span>Página {historyPage} · até 25 alterações</span>
              {historyPage * 25 < history.count && (
                <Link href={link(historyPage + 1, 0)}>
                  Alterações anteriores
                </Link>
              )}
            </div>
            {detail && (
              <article className="stack">
                <h3>
                  Versão {detail.revision} · {dateBR(detail.created_at)}
                </h3>
                <p>
                  {detail.actor || "Estado inicial"} · {detail.reason}
                </p>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Campo alterado</th>
                        <th>Antes</th>
                        <th>Depois</th>
                      </tr>
                    </thead>
                    <tbody>
                      {keys
                        .filter(
                          (k) =>
                            !k.endsWith("photos") && !k.endsWith("documents"),
                        )
                        .map((k) => (
                          <tr key={k}>
                            <th>
                              {k
                                .split(".")
                                .map((p) => names[p] || p)
                                .join(" / ")}
                            </th>
                            <td style={{ overflowWrap: "anywhere" }}>
                              {before[k] || "—"}
                            </td>
                            <td style={{ overflowWrap: "anywhere" }}>
                              {after[k] || "—"}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
                <div className="detail-grid">
                  <section>
                    <h4>Fotografias anteriores</h4>
                    <RevisionPhotos
                      snapshot={detail.before}
                      page={photoPage}
                      href={(pp) => link(historyPage, revision, pp)}
                    />
                  </section>
                  <section>
                    <h4>Fotografias desta versão</h4>
                    <RevisionPhotos
                      snapshot={detail.after}
                      page={photoPage}
                      href={(pp) => link(historyPage, revision, pp)}
                    />
                  </section>
                </div>
              </article>
            )}
          </>
        }
      />
      <p className="fine-print">
        Controle interno de localização e rastreabilidade. Não substitui a
        documentação oficial de manutenção aeronáutica.
      </p>
    </section>
  );
}
