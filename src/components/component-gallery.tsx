"use client";
import { useRef, useState } from "react";
import type { ComponentPhoto } from "@/lib/domain/components";
import { label } from "@/lib/domain/resources";
import { dateBR } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { OperationForm } from "./operation-form";
export function ComponentGallery({
  photos,
  partId,
  version,
  currentInstallation,
  mainPhoto,
  editable = false,
}: {
  photos: ComponentPhoto[];
  partId?: string;
  version?: number;
  currentInstallation?: string;
  mainPhoto?: string | null;
  editable?: boolean;
}) {
  const [selected, setSelected] = useState<ComponentPhoto | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  return (
    <>
      <div className="component-gallery">
        {photos.map((p) => (
          <article className="component-photo" key={p.id}>
            {p.document_versions?.scan_status === "clean" ? (
              <button
                className="component-image-button"
                onClick={() => {
                  setSelected(p);
                  setError("");
                }}
                aria-label={`Ampliar: ${p.caption}`}
              >
                {/* Private bytes are served by an authenticated, hash-verified endpoint. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  loading="lazy"
                  src={`/api/documents/${p.document_versions.id}`}
                  alt={p.caption}
                />
              </button>
            ) : (
              <p className="notice">
                {p.document_versions?.scan_status === "rejected"
                  ? "Foto bloqueada pela verificação"
                  : "Foto aguardando verificação de segurança"}
              </p>
            )}
            <p>
              {p.caption}{" "}
              {mainPhoto === p.id && <span className="badge">Principal</span>}
            </p>
            <small>
              {label(p.kind)} · {dateBR(p.created_at)} ·{" "}
              {p.mechanics?.name || "Responsável registrado"}
            </small>
            {editable && partId && version && (
              <div className="record-actions">
                <OperationForm
                  title="Corrigir descrição da foto"
                  variant="outline"
                  fields={[
                    {
                      key: "caption",
                      label: "Descrição",
                      type: "textarea",
                      required: true,
                    },
                  ]}
                  initial={{ caption: p.caption }}
                  command={{
                    action: "component_photo_edit",
                    data: {
                      part_id: partId,
                      version,
                      photo_id: p.id,
                      photo_version: p.version,
                    },
                  }}
                />
                {p.installation_id === currentInstallation &&
                  mainPhoto !== p.id && (
                    <OperationForm
                      title="Definir como principal"
                      variant="outline"
                      command={{
                        action: "component_main_photo",
                        data: { part_id: partId, version, photo_id: p.id },
                      }}
                    />
                  )}
              </div>
            )}
          </article>
        ))}
      </div>
      {photos.length === 0 && (
        <p>Nenhuma fotografia nesta página do histórico.</p>
      )}
      <Dialog
        open={!!selected}
        onOpenChange={(v) => {
          if (!v) setSelected(null);
        }}
      >
        <DialogContent className="component-photo-dialog">
          <DialogTitle>Fotografia do componente</DialogTitle>
          <DialogDescription>{selected?.caption}</DialogDescription>
          <div className="component-fullscreen" ref={container}>
            {selected?.document_versions && (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/documents/${selected.document_versions.id}`}
                  alt={selected.caption}
                  onError={() =>
                    setError(
                      "Não foi possível abrir a foto. Confira a conexão e a sessão e tente novamente.",
                    )
                  }
                />
              </>
            )}
            <button
              className="button outline"
              onClick={() => {
                if (document.fullscreenElement) void document.exitFullscreen();
                else if (container.current?.requestFullscreen)
                  void container.current
                    .requestFullscreen()
                    .catch(() =>
                      setError(
                        "Tela cheia indisponível neste navegador. A foto continua ampliada.",
                      ),
                    );
                else
                  setError(
                    "Tela cheia indisponível neste navegador. A foto continua ampliada.",
                  );
              }}
            >
              Tela cheia
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </DialogContent>
      </Dialog>
    </>
  );
}
