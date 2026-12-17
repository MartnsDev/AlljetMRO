"use client";
/* eslint-disable @next/next/no-img-element -- Private images require the authenticated proxy, without a public optimizer. */
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
export function TrackedPhotoViewer({
  id,
  title,
}: {
  id: string;
  title: string;
}) {
  const [open, setOpen] = useState(false),
    [error, setError] = useState(false),
    src = "/api/documents/" + id + "?signed=1";
  return (
    <>
      <button
        type="button"
        className="photo-button"
        aria-label={"Ampliar: " + title}
        onClick={() => {
          setError(false);
          setOpen(true);
        }}
      >
        <img
          src={src}
          alt={title}
          width={300}
          height={220}
          loading="lazy"
          style={{ width: "100%", maxWidth: 360, objectFit: "contain" }}
          onError={() => setError(true)}
        />
      </button>
      {error && !open && (
        <p role="alert">
          Não foi possível abrir a foto. Confira a conexão e a sessão.
        </p>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Fotografia privada do registro operacional.
          </DialogDescription>
          {!error ? (
            <img
              src={src}
              alt={title}
              style={{ width: "100%", maxHeight: "75vh", objectFit: "contain" }}
              onError={() => setError(true)}
            />
          ) : (
            <p role="alert">
              Não foi possível abrir a foto. Confira a conexão e entre novamente
              se necessário.
            </p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
