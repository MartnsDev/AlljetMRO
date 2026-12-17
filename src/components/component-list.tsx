import { TrackingPhoto } from "./part-tracking-panel";
import type { TrackedPartRow } from "@/lib/server/part-tracking";
import Link from "next/link";
import {
  componentList,
  componentsReady,
  type ComponentQuery,
} from "@/lib/server/components";
import { label } from "@/lib/domain/resources";
import { dateBR } from "@/lib/utils";
export async function ComponentList({
  aircraft,
  query = {},
}: {
  aircraft?: string;
  query?: ComponentQuery;
}) {
  query = Object.fromEntries(
    Object.entries(query).filter(([, v]) => typeof v === "string"),
  );
  if (!(await componentsReady()))
    return (
      <section className="card">
        <h2>Componentes Instalados</h2>
        <p>O módulo aguarda a migração aprovada neste ambiente.</p>
      </section>
    );
  const { rows, count, page } = await componentList(query, aircraft);
  const href = (next: number) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v) p.set(k, v);
    p.set("page", String(next));
    return `?${p}#componentes`;
  };
  return (
    <section className="card stack" id="componentes">
      <div className="section-heading">
        <div>
          <span className="eyebrow">RASTREABILIDADE INDIVIDUAL</span>
          <h2>Componentes Instalados</h2>
        </div>
        <Link
          className="button"
          href={`/components/new${aircraft ? `?aircraft=${aircraft}` : ""}`}
        >
          Cadastrar componente
        </Link>
      </div>
      <form className="component-filters" action="#componentes">
        <label>
          Pesquisar componentes
          <input
            name="q"
            maxLength={100}
            defaultValue={query.q}
            placeholder="Nome, P/N, S/N, matrícula, ATA ou código"
          />
        </label>
        <label>
          Registros
          <select name="state" defaultValue={query.state || "installed"}>
            <option value="installed">Instalados</option>
            <option value="removed">Removidos anteriormente</option>
            <option value="all">Todos / estoque</option>
          </select>
        </label>
        <label>
          Organizar por
          <select name="group" defaultValue={query.group || "system"}>
            <option value="system">Sistema</option>
            <option value="category">Categoria</option>
            <option value="ata">Capítulo ATA</option>
            <option value="position">Posição</option>
          </select>
        </label>
        <label>
          Visualização
          <select name="view" defaultValue={query.view || "cards"}>
            <option value="cards">Cartões</option>
            <option value="table">Tabela</option>
          </select>
        </label>
        <button className="button">Pesquisar</button>
      </form>
      <p>
        {count} componente(s) · página {page} · até 25 por página
      </p>
      {query.view === "table" ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {[
                  "Componente",
                  "P/N",
                  "S/N",
                  "Matrícula / local",
                  "Sistema / ATA",
                  "Posição",
                  "Condição",
                  "Instalação / registro",
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(rows as TrackedPartRow[]).map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link href={`/records/part_instances/${r.id}`}>
                      {r.name}
                    </Link>
                  </td>
                  <td>{r.part_number}</td>
                  <td>{r.serial_number}</td>
                  <td>{r.registration || r.location || "Não informado"}</td>
                  <td>
                    {r.system || "—"} / {r.ata || "—"}
                  </td>
                  <td>{r.position || "—"}</td>
                  <td>
                    {label(r.condition)} · {label(r.logistics)}
                  </td>
                  <td>
                    {r.installed_at || "Data física não informada"}
                    <br />
                    {dateBR(r.registered_at || r.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="component-cards">
          {(rows as TrackedPartRow[]).map((r) => (
            <article className="component-card" key={r.id}>
              <Link href={`/records/part_instances/${r.id}`}>
                {r.photo_version_id ? (
                  <>
                    {/* Authenticated private endpoint; never a public/signed storage URL. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      loading="lazy"
                      src={`/api/documents/${r.photo_version_id}`}
                      alt={`Fotografia registrada: ${r.name}`}
                    />
                  </>
                ) : (
                  <div className="component-placeholder">
                    Sem foto principal liberada
                  </div>
                )}
                <h3>{r.name}</h3>
              </Link>
              <p>
                P/N {r.part_number} · S/N {r.serial_number}
              </p>
              <p>
                {r.registration || r.location || "Local não informado"} ·{" "}
                {r.position || "Sem posição"}
              </p>
              <p>
                {r.system || "Sistema não informado"} · ATA {r.ata || "—"} ·{" "}
                {r.category || "Sem categoria"}
              </p>
              <p>
                <span className="badge">{label(r.logistics)}</span>{" "}
                {label(r.condition)}
              </p>
              {r.location_photo_status !== undefined && (
                <TrackingPhoto
                  id={r.location_photo_version_id}
                  status={r.location_photo_status}
                  title="Localização atual"
                  date={r.location_photo_created_at}
                />
              )}
              <p>
                {r.location} · {label(r.work_status)}
              </p>
              <small>
                Instalação: {r.installed_at || "data física não informada"}
                <br />
                Registro: {dateBR(r.registered_at || r.created_at)}
              </small>
            </article>
          ))}
        </div>
      )}
      {!rows.length && (
        <p>
          Nenhum componente encontrado. Ajuste os filtros ou cadastre uma
          unidade.
        </p>
      )}
      <nav className="pagination" aria-label="Páginas dos componentes">
        {page > 1 && <Link href={href(page - 1)}>Anterior</Link>}
        {page * 25 < count && <Link href={href(page + 1)}>Próxima</Link>}
      </nav>
      <p className="fine-print">
        Fotografias são evidências do registro. Não confirmam automaticamente
        condição técnica, instalação atual ou aeronavegabilidade.
      </p>
    </section>
  );
}
