"use client";
/* eslint-disable @next/next/no-img-element -- Local photo previews use blob URLs. */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { OperationForm } from "./operation-form";
import { preparePhoto } from "@/lib/photo";
import {
  partRegister,
  partLocationUpdate,
  type PartPhotoManifest,
  type TrackedSnapshot,
} from "@/lib/domain/part-tracking";
import type { Field } from "@/lib/domain/resources";
type Prepared = { file: File; meta: PartPhotoManifest; url: string };
function LocationPicker({
  initial,
  initialLabel,
  onSelect,
}: {
  initial?: string;
  initialLabel: string;
  onSelect: (id: string, label: string) => void;
}) {
  const [q, setQ] = useState(""),
    [page, setPage] = useState(1),
    [rows, setRows] = useState<{ id: string; label: string }[]>([]),
    [count, setCount] = useState(0),
    [error, setError] = useState(""),
    [selected, setSelected] = useState(initial || "");
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void fetch(
        "/api/parts/locations?" +
          new URLSearchParams({ q, page: String(page) }),
        { signal: controller.signal },
      )
        .then(async (r) => {
          const b = await r.json();
          if (!r.ok) throw Error(b.error);
          setRows(b.data.rows);
          setCount(b.data.count);
          setError("");
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(e.message);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q, page]);
  return (
    <fieldset className="stack">
      <legend>Localização completa</legend>
      <label>
        Buscar hangar, baia, carrinho ou gaveta
        <input
          value={q}
          maxLength={100}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
      </label>
      <label>
        Destino
        <select
          name="location_id"
          value={selected}
          onChange={(e) => {
            setSelected(e.target.value);
            onSelect(
              e.target.value,
              rows.find((row) => row.id === e.target.value)?.label ||
                initialLabel,
            );
          }}
        >
          <option value="">
            Selecione o local (deixe vazio para instalação inicial)
          </option>
          {selected && !rows.some((r) => r.id === selected) && (
            <option value={selected}>
              {initialLabel || "Local selecionado"}
            </option>
          )}
          {rows.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </select>
      </label>
      <div className="form-actions">
        <button
          type="button"
          disabled={page === 1}
          onClick={() => setPage(page - 1)}
        >
          Anterior
        </button>
        <span>
          Página {page} · {count} locais
        </span>
        <button
          type="button"
          disabled={page * 25 >= count}
          onClick={() => setPage(page + 1)}
        >
          Próxima
        </button>
      </div>
      <a href="/records/locations" target="_blank" rel="noreferrer">
        Cadastrar hangar, baia, armário, carrinho ou gaveta
      </a>
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
export function PartEditor({
  snapshot,
  installationId,
  aircraft,
}: {
  snapshot?: TrackedSnapshot;
  installationId?: string;
  aircraft?: string;
}) {
  const router = useRouter(),
    [photos, setPhotos] = useState<Prepared[]>([]),
    [error, setError] = useState(""),
    [preparing, setPreparing] = useState(false);
  const prepared = useRef<Prepared[]>([]),
    lock = useRef(false);
  const [location, setLocation] = useState(
    String(snapshot?.unit.location_id || ""),
  );
  const [locationLabel, setLocationLabel] = useState(
    snapshot?.location.label || "",
  );
  useEffect(
    () => () => {
      for (const photo of prepared.current) URL.revokeObjectURL(photo.url);
    },
    [],
  );
  const unit = snapshot?.unit,
    profile = snapshot?.profile || {},
    update = Boolean(unit);
  const disabled =
    unit && ["external", "transit"].includes(String(unit.logistics));
  if (disabled)
    return (
      <p className="notice">
        Peça em serviço externo ou trânsito. Registre o retorno em{" "}
        <Link href="/records/external_shipments">Remessas externas</Link> antes
        de alterar a localização.
      </p>
    );
  const field = (
    key: string,
    label: string,
    type = "text",
    required = false,
  ): Field => ({ key, label, type, required });
  const fields: Field[] = [
    field("name", "Nome da peça", "text", true),
    field("description", "Descrição", "textarea"),
    ...(!update
      ? [
          field("part_number", "Part Number", "text", true),
          field("serial_number", "Serial Number", "text", true),
          field("manufacturer", "Fabricante"),
          field(
            "initial_state",
            "Situação inicial",
            "select:stored,installed",
            true,
          ),
          field("position", "Posição de instalação"),
          field("installed_at", "Data da instalação", "date"),
        ]
      : []),
    field(
      "condition",
      "Condição",
      "select:pending,serviceable,unserviceable,quarantine,scrap",
      true,
    ),
    field("documentation", "Documentação", "select:pending,complete", true),
    field(
      "work_status",
      "Situação de trabalho",
      "select:not_informed,in_maintenance,in_inspection",
      true,
    ),
    field("linked_aircraft_id", "Aeronave vinculada", "ref:aircraft"),
    field(
      "responsible_mechanic_id",
      "Mecânico responsável pela peça",
      "ref:mechanics",
    ),
    field("work_order_id", "Ordem de serviço", "ref:work_orders"),
    ...(installationId
      ? [field("removed_at", "Data da remoção", "date", true)]
      : []),
    field("location_detail", "Localização personalizada", "textarea"),
    field("notes", "Observações", "textarea"),
  ];
  async function add(files: FileList | null, kind: "general" | "location") {
    if (!files || lock.current) return;
    lock.current = true;
    setPreparing(true);
    setError("");
    const added: Prepared[] = [];
    try {
      if (prepared.current.length + files.length > 4)
        throw Error("Envie até quatro fotos por atualização.");
      for (const source of Array.from(files)) {
        const file = await preparePhoto(source, 1048576),
          buffer = await file.arrayBuffer(),
          hash = await crypto.subtle.digest("SHA-256", buffer);
        added.push({
          file,
          url: URL.createObjectURL(file),
          meta: {
            document_id: crypto.randomUUID(),
            caption:
              kind === "location"
                ? "Localização da peça"
                : "Fotografia da peça",
            kind,
            sha256: Array.from(new Uint8Array(hash), (v) =>
              v.toString(16).padStart(2, "0"),
            ).join(""),
            mime_type: "image/jpeg",
            size_bytes: file.size,
          },
        });
      }
      prepared.current = [...prepared.current, ...added];
      setPhotos(prepared.current);
    } catch (e) {
      for (const photo of added) URL.revokeObjectURL(photo.url);
      setError(e instanceof Error ? e.message : "Falha ao preparar foto.");
    } finally {
      lock.current = false;
      setPreparing(false);
    }
  }
  return (
    <OperationForm
      title={
        update ? "Atualizar peça e localização" : "Cadastrar peça com fotos"
      }
      automaticActor
      refreshOnSuccess={update}
      fields={fields}
      initial={{
        location_detail: unit?.location_detail,
        name: profile.name || snapshot?.catalog.name,
        description: profile.description,
        notes: profile.notes,
        condition: unit?.condition || "pending",
        documentation: unit?.documentation || "pending",
        work_status: unit?.work_status || "not_informed",
        linked_aircraft_id: unit?.linked_aircraft_id || aircraft,
        responsible_mechanic_id: unit?.responsible_mechanic_id,
        initial_state: "stored",
      }}
      command={{ action: update ? "part_location_update" : "part_register" }}
      buildData={(data) => {
        if (preparing || lock.current)
          throw Error("Aguarde a preparação das fotos.");
        const input = {
          ...data,
          location_id: location || null,
          photos: prepared.current.map((p) => p.meta),
          ...(update
            ? {
                part_id: unit!.id,
                version: unit!.version,
                installation_id: installationId || null,
              }
            : {}),
        };
        const result = (update ? partLocationUpdate : partRegister).safeParse(
          input,
        );
        if (!result.success)
          throw Error(result.error.issues.map((i) => i.message).join(" "));
        return result.data;
      }}
      hiddenSummaryKeys={["photos", "profile"]}
      reviewData={(data) => ({
        ...Object.fromEntries(
          Object.entries(data).filter(
            ([key]) =>
              ![
                "photos",
                "profile",
                "part_id",
                "version",
                "installation_id",
                "location_id",
              ].includes(key),
          ),
        ),
        Destino: locationLabel || "Aeronave e posição informadas",
        "Fotografias novas": prepared.current.length,
      })}
      content={
        <div className="stack">
          <LocationPicker
            initial={location}
            initialLabel={locationLabel}
            onSelect={(id, label) => {
              setLocation(id);
              setLocationLabel(id ? label : "");
            }}
          />
          {snapshot && (
            <p>
              Local atual: {snapshot.location.label}. Mudanças de local exigem
              fotos novas da peça e do destino.
            </p>
          )}
          {installationId && (
            <p className="notice">
              Esta atualização registra a remoção da aeronave. A documentação
              ficará pendente; informe data, destino e novas fotografias.
            </p>
          )}
          <fieldset className="stack">
            <legend>Fotografias da peça e da localização</legend>
            <p>
              Até quatro fotos por atualização, comprimidas para até 1 MB cada.
              Confira a legibilidade antes de salvar.
            </p>
            {(["general", "location"] as const).map((kind) => (
              <div key={kind}>
                <strong>{kind === "location" ? "Localização" : "Peça"}</strong>
                <label>
                  Tirar foto
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    disabled={preparing}
                    onChange={(e) => {
                      void add(e.target.files, kind);
                      e.target.value = "";
                    }}
                  />
                </label>
                <label>
                  Selecionar da galeria
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={preparing}
                    onChange={(e) => {
                      void add(e.target.files, kind);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
            ))}
            {photos.map((photo, index) => (
              <div className="card" key={photo.meta.document_id}>
                <a href={photo.url} target="_blank" rel="noreferrer">
                  <img
                    src={photo.url}
                    alt={photo.meta.caption}
                    width={240}
                    height={180}
                    style={{ objectFit: "contain", maxWidth: "100%" }}
                  />
                </a>
                <label>
                  Legenda
                  <input
                    value={photo.meta.caption}
                    maxLength={1000}
                    required
                    onChange={(e) => {
                      prepared.current = prepared.current.map((p, i) =>
                        i === index
                          ? {
                              ...p,
                              meta: { ...p.meta, caption: e.target.value },
                            }
                          : p,
                      );
                      setPhotos(prepared.current);
                    }}
                  />
                </label>
                <p>
                  {photo.meta.kind === "location"
                    ? "Foto da localização"
                    : "Foto da peça"}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    URL.revokeObjectURL(photo.url);
                    prepared.current = prepared.current.filter(
                      (p) => p !== photo,
                    );
                    setPhotos(prepared.current);
                  }}
                >
                  Remover do envio
                </button>
              </div>
            ))}
            {preparing && <p role="status">Preparando fotos…</p>}
            {error && <p role="alert">{error}</p>}
          </fieldset>
        </div>
      }
      execute={async (payload) => {
        const form = new FormData();
        form.set("payload", JSON.stringify(payload));
        prepared.current.forEach((p, i) => form.set("file" + i, p.file));
        const response = await fetch("/api/parts/update", {
            method: "POST",
            body: form,
            signal: AbortSignal.timeout(60000),
          }),
          body = await response.json();
        if (!response.ok) throw Error(body.error);
        return body.data;
      }}
      onSuccess={(result) => {
        for (const photo of prepared.current) URL.revokeObjectURL(photo.url);
        prepared.current = [];
        setPhotos([]);
        if (!update && result && typeof result === "object" && "id" in result)
          router.push("/records/part_instances/" + String(result.id));
      }}
    />
  );
}
