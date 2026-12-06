"use client";
import { useEffect, useRef, useState } from "react";
import { preparePhoto } from "@/lib/photo";
import { OperationForm } from "./operation-form";
import { useHydrated } from "@/lib/use-hydrated";
type Prepared = { file: File; hash: string; documentId: string };
export function ComponentPhotoUpload({
  partId,
  version,
  installationId,
}: {
  partId: string;
  version: number;
  installationId: string | null;
}) {
  const ready = useHydrated();
  const [queue, setQueue] = useState<Prepared[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const current = queue[0];
  async function select(files: FileList | null) {
    if (!files?.length) return;
    const run = ++generation.current;
    setBusy(true);
    setError("");
    const prepared: Prepared[] = [];
    try {
      if (files.length > 20) throw Error("Selecione até 20 fotos por vez.");
      for (const original of Array.from(files)) {
        const file = await preparePhoto(original);
        const digest = await crypto.subtle.digest(
          "SHA-256",
          await file.arrayBuffer(),
        );
        prepared.push({
          file,
          hash: Array.from(new Uint8Array(digest))
            .map((b) => b.toString(16).padStart(2, "0"))
            .join(""),
          documentId: crypto.randomUUID(),
        });
      }
      if (run === generation.current) setQueue((q) => [...q, ...prepared]);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Não foi possível preparar as fotos.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="card component-upload">
      <summary>Atualizar fotografias</summary>
      <div className="stack">
        <p>
          Adicione evidências do mesmo componente. Esta ação não registra
          substituição física.
        </p>
        <label>
          Tirar foto
          <input
            type="file"
            accept="image/*"
            capture="environment"
            disabled={!ready || busy}
            onChange={(e) => {
              void select(e.currentTarget.files);
              e.currentTarget.value = "";
            }}
          />
        </label>
        <label>
          Selecionar fotos da galeria
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={!ready || busy}
            onChange={(e) => {
              void select(e.currentTarget.files);
              e.currentTarget.value = "";
            }}
          />
        </label>
        <p className="fine-print">
          JPEG com até 3.000 pixels e 4 MB por foto, sem geolocalização. Confira
          a legibilidade na prévia antes de enviar. Data e responsável do
          registro são automáticos; não representam a data original da captura.
          Arquivos aguardam verificação de segurança.
        </p>
        {busy && <p role="status">Preparando fotografias…</p>}
        {error && <p role="alert">{error}</p>}
        {current && (
          <PhotoItem
            key={current.documentId}
            item={current}
            partId={partId}
            version={version}
            installationId={installationId}
            onSaved={() => setQueue((q) => q.slice(1))}
          />
        )}
        {queue.length > 0 && (
          <p role="status">
            {queue.length} fotografia(s) na fila. Cada foto recebe sua própria
            descrição e confirmação. Se a conexão falhar, mantenha esta página
            aberta para repetir a mesma operação.
          </p>
        )}
      </div>
    </details>
  );
}
function PhotoItem({
  item,
  partId,
  version,
  installationId,
  onSaved,
}: {
  item: Prepared;
  partId: string;
  version: number;
  installationId: string | null;
  onSaved: () => void;
}) {
  const preview = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const element = preview.current;
    if (!element) return;
    const url = URL.createObjectURL(item.file);
    element.src = url;
    return () => {
      element.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [item.file]);
  return (
    <div className="stack">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className="component-preview"
        ref={preview}
        alt="Prévia da fotografia selecionada"
      />
      <p className="fine-print">
        {Math.ceil(item.file.size / 1024)} KB após preparação. Confira a
        legibilidade antes de registrar.
      </p>
      <OperationForm
        title="Registrar fotografia privada"
        fields={[
          {
            key: "caption",
            label: "Descrição da fotografia",
            type: "textarea",
            required: true,
          },
          {
            key: "kind",
            label: "Tipo da fotografia",
            type: "select:general,identification,plate,serial,location,detail",
            required: true,
          },
        ]}
        command={{
          action: "component_photo",
          data: {
            part_id: partId,
            version,
            installation_id: installationId,
            document_id: item.documentId,
            sha256: item.hash,
            mime_type: item.file.type,
            size_bytes: item.file.size,
          },
        }}
        hiddenSummaryKeys={[
          "sha256",
          "document_id",
          "part_id",
          "installation_id",
          "version",
          "mime_type",
          "size_bytes",
        ]}
        execute={async (payload) => {
          const form = new FormData();
          form.set("file", item.file);
          form.set("payload", JSON.stringify(payload));
          const r = await fetch("/api/documents/upload", {
            method: "POST",
            body: form,
            signal: AbortSignal.timeout(45000),
          });
          const b = await r.json();
          if (!r.ok) throw Error(b.error);
        }}
        onSuccess={onSaved}
      />
    </div>
  );
}
