"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  Keyboard,
  Flashlight,
  ScanLine,
  CheckCircle2,
} from "lucide-react";
import type { IScannerControls } from "@zxing/browser";
import { Button } from "./ui/button";
import { parseScanInput, type ScanResult } from "@/lib/domain/scan";
import { useHydrated } from "@/lib/use-hydrated";
import { decodeQrFrame } from "@/lib/qr-frame";
import { resources } from "@/lib/domain/resources";
type Phase = "idle" | "starting" | "scanning" | "photo" | "resolving";
type Capabilities = MediaTrackCapabilities & {
  torch?: boolean;
  focusMode?: string[];
};
function cameraError(error: unknown) {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Permita o acesso à câmera nas configurações do navegador ou use uma foto e a leitura manual.";
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return "Câmera não encontrada. Selecione outro dispositivo ou use uma foto e a leitura manual.";
  if (name === "NotReadableError" || name === "AbortError")
    return "A câmera está ocupada ou indisponível. Feche outros aplicativos e tente novamente.";
  return "Não foi possível abrir a câmera. Confira o dispositivo e use uma foto ou a leitura manual.";
}
export function QrScanner() {
  const ready = useHydrated();
  const video = useRef<HTMLVideoElement>(null),
    stream = useRef<MediaStream | null>(null),
    controls = useRef<IScannerControls | null>(null),
    generation = useRef(0),
    locked = useRef(false),
    request = useRef<AbortController | null>(null),
    lastRead = useRef({ code: "", at: 0 });
  const [phase, setPhase] = useState<Phase>("idle"),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [result, setResult] = useState<ScanResult | null>(null),
    [cameras, setCameras] = useState<MediaDeviceInfo[]>([]),
    [camera, setCamera] = useState(""),
    [torchAvailable, setTorchAvailable] = useState(false),
    [torch, setTorch] = useState(false),
    [cameraNote, setCameraNote] = useState("");
  const releaseMedia = useCallback(() => {
    controls.current?.stop();
    controls.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
  }, []);
  const cancel = useCallback(() => {
    generation.current++;
    request.current?.abort();
    request.current = null;
    locked.current = false;
    releaseMedia();
  }, [releaseMedia]);
  function stop() {
    cancel();
    setPhase("idle");
    setTorch(false);
    setTorchAvailable(false);
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) {
        cancel();
        setPhase("idle");
        setTorch(false);
        setTorchAvailable(false);
      }
    };
    const leave = () => {
      cancel();
      setPhase("idle");
      setTorch(false);
      setTorchAvailable(false);
    };
    const offline = () => {
      cancel();
      setPhase("idle");
      setResult(null);
      setNotice("");
      lastRead.current = { code: "", at: 0 };
      setError(
        "Sem conexão com a internet. Nenhum registro foi confirmado; conecte-se e tente novamente.",
      );
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", leave);
    window.addEventListener("offline", offline);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("offline", offline);
      cancel();
    };
  }, [cancel]);
  async function resolveCode(raw: string, expected = generation.current) {
    if (locked.current || expected !== generation.current) return;
    try {
      parseScanInput(raw, window.location.origin);
    } catch {
      stop();
      setResult(null);
      setNotice("");
      setError(
        "Etiqueta inválida. Use o QR Code de uma ficha deste sistema ou informe um código de até 100 caracteres.",
      );
      return;
    }
    const code = raw.trim();
    if (
      lastRead.current.code === code &&
      Date.now() - lastRead.current.at < 1500
    ) {
      stop();
      setNotice(
        "Esta etiqueta já foi lida. Confira o resultado abaixo ou leia outro código.",
      );
      return;
    }
    if (!navigator.onLine) {
      stop();
      setError(
        "Sem conexão com a internet. Conecte-se para consultar o registro.",
      );
      return;
    }
    cancel();
    const current = generation.current;
    locked.current = true;
    releaseMedia();
    setPhase("resolving");
    setError("");
    setNotice("");
    setResult(null);
    setTorch(false);
    setTorchAvailable(false);
    const controller = new AbortController();
    request.current = controller;
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(
        "/api/scan?code=" + encodeURIComponent(code),
        {
          signal: controller.signal,
          cache: "no-store",
          credentials: "same-origin",
        },
      );
      let body;
      try {
        body = await response.json();
      } catch {
        throw Error("O servidor não respondeu corretamente. Tente novamente.");
      }
      if (current !== generation.current) return;
      if (!response.ok)
        throw Error(body.error || "Não foi possível consultar o registro.");
      setResult(body as ScanResult);
      lastRead.current = { code, at: Date.now() };
      if (!body.matches.length)
        setNotice(
          "Nenhum registro encontrado para esta etiqueta. Confira o código; nenhum registro foi associado.",
        );
      else
        setNotice(
          body.matches.length > 1 || body.truncated
            ? "Código duplicado ou ambíguo. Confira os identificadores e escolha a ficha correta."
            : "Etiqueta identificada. Confira os dados antes de abrir a ficha.",
        );
    } catch (error) {
      if (current === generation.current)
        setError(
          !navigator.onLine
            ? "Sem conexão com a internet. Conecte-se e tente novamente."
            : error instanceof TypeError
              ? "Falha de comunicação. Confira a conexão e tente novamente."
              : error instanceof Error && error.name !== "AbortError"
                ? error.message
                : "A consulta demorou mais que o esperado. Tente novamente.",
        );
    } finally {
      clearTimeout(timeout);
      if (current === generation.current) {
        request.current = null;
        locked.current = false;
        setPhase("idle");
      }
    }
  }
  async function start(deviceId = camera) {
    cancel();
    lastRead.current = { code: "", at: 0 };
    setResult(null);
    setError("");
    setNotice("");
    setCameraNote("");
    setTorch(false);
    setTorchAvailable(false);
    setPhase("starting");
    const current = generation.current;
    if (!navigator.mediaDevices?.getUserMedia) {
      setPhase("idle");
      setError(
        "A câmera precisa de HTTPS e de um navegador compatível. Use uma foto ou a leitura manual.",
      );
      return;
    }
    try {
      const { barcodeReader } = await import("@/lib/barcode-reader");
      const reader = await barcodeReader();
      if (current !== generation.current) return;
      const media = await navigator.mediaDevices.getUserMedia({
        video: deviceId
          ? { deviceId: { exact: deviceId }, width: { ideal: 1280 } }
          : { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
        audio: false,
      });
      if (current !== generation.current || !video.current) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = media;
      setPhase("scanning");
      const track = media.getVideoTracks()[0];
      track?.addEventListener(
        "ended",
        () => {
          if (current === generation.current) {
            stop();
            setError(
              "A câmera foi desconectada. Selecione outro dispositivo ou use uma foto.",
            );
          }
        },
        { once: true },
      );
      const capabilities = track?.getCapabilities?.() as
        Capabilities | undefined;
      setTorchAvailable(Boolean(capabilities?.torch));
      if (capabilities?.focusMode?.includes("continuous"))
        try {
          await track.applyConstraints({
            advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet],
          });
        } catch {
          setCameraNote(
            "Foco automático indisponível. Ajuste a distância até a etiqueta ficar nítida.",
          );
        }
      if (current !== generation.current) {
        media.getTracks().forEach((t) => t.stop());
        return;
      }
      if (navigator.mediaDevices.enumerateDevices)
        void navigator.mediaDevices
          .enumerateDevices()
          .then((devices) => {
            if (current === generation.current) {
              setCameras(devices.filter((d) => d.kind === "videoinput"));
              setCamera(track?.getSettings?.().deviceId || deviceId);
            }
          })
          .catch(() => {
            if (current === generation.current)
              setCameraNote(
                "A lista de câmeras não está disponível neste navegador.",
              );
          });
      let decoding = false,
        lastQrAttempt = 0;
      const scanner = await reader.decodeFromStream(
        media,
        video.current,
        (decoded, _error, controller) => {
          if (current !== generation.current) {
            controller.stop();
            return;
          }
          if (locked.current) return;
          if (decoded) {
            void resolveCode(decoded.getText(), current);
            return;
          }
          if (!decoding && video.current && Date.now() - lastQrAttempt >= 400) {
            decoding = true;
            lastQrAttempt = Date.now();
            void decodeQrFrame(video.current)
              .then((code) => {
                if (code && current === generation.current)
                  void resolveCode(code, current);
              })
              .catch(() => {
                if (current === generation.current) {
                  stop();
                  setError(
                    "Não foi possível ler os quadros da câmera. Use uma foto ou a leitura manual.",
                  );
                }
              })
              .finally(() => {
                decoding = false;
              });
          }
        },
      );
      if (current !== generation.current) scanner.stop();
      else controls.current = scanner;
    } catch (error) {
      if (current !== generation.current) return;
      if (
        error instanceof DOMException &&
        ["NotFoundError", "OverconstrainedError"].includes(error.name)
      )
        setCamera("");
      stop();
      setError(cameraError(error));
    }
  }
  async function readPhoto(file?: File) {
    if (!file) return;
    cancel();
    lastRead.current = { code: "", at: 0 };
    const current = generation.current;
    locked.current = true;
    setResult(null);
    setError("");
    setNotice("");
    setPhase("photo");
    try {
      const { readBarcodePhoto } = await import("@/lib/barcode-reader");
      const code = await readBarcodePhoto(file);
      if (current !== generation.current) return;
      if (!code)
        throw Error(
          "Não encontrei um QR Code ou código de barras legível. Aproxime a etiqueta, evite reflexos ou informe o código manualmente.",
        );
      locked.current = false;
      await resolveCode(code, current);
    } catch (error) {
      if (current === generation.current) {
        setError(
          error instanceof Error
            ? error.message
            : "Não foi possível ler a foto.",
        );
        setPhase("idle");
        locked.current = false;
      }
    }
  }
  async function toggleTorch() {
    const current = generation.current;
    const track = stream.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({
        advanced: [{ torch: !torch } as MediaTrackConstraintSet],
      });
      if (current === generation.current) setTorch(!torch);
    } catch {
      if (current !== generation.current) return;
      setError(
        "Não foi possível alterar a iluminação desta câmera. Use a luz ambiente ou uma foto.",
      );
    }
  }
  const active = phase === "scanning",
    busy = phase !== "idle" && phase !== "scanning";
  return (
    <section className="card stack scanner" aria-labelledby="scanner-title">
      <div className="scanner-heading">
        <h2 id="scanner-title">
          <ScanLine size={22} /> Ler etiqueta do hangar
        </h2>
        <span className="badge">Leitura local</span>
      </div>
      <p>
        Centralize uma etiqueta, mantenha a câmera estável e evite reflexos.
        Apenas o código lido é consultado; a imagem não é enviada nem
        armazenada.
      </p>
      <div className="scanner-viewport" data-active={active}>
        <video
          ref={video}
          playsInline
          muted
          aria-label="Prévia da câmera para leitura QR"
          style={{ display: active ? "block" : "none" }}
        />
        {active ? (
          <div className="scanner-guide" aria-hidden="true" />
        ) : (
          <div className="scanner-placeholder">
            <Camera size={36} />
            <span>
              {phase === "starting"
                ? "Aguardando câmera e permissão…"
                : phase === "photo"
                  ? "Lendo a fotografia…"
                  : phase === "resolving"
                    ? "Consultando o registro…"
                    : "Câmera, fotografia ou leitor físico"}
            </span>
          </div>
        )}
      </div>
      <div className="scanner-controls">
        {active || busy ? (
          <Button variant="outline" onClick={stop}>
            {active || phase === "starting"
              ? "Encerrar câmera"
              : "Cancelar leitura"}
          </Button>
        ) : (
          <Button disabled={!ready} onClick={() => void start()}>
            <Camera size={18} /> Iniciar câmera
          </Button>
        )}
        {active && torchAvailable && (
          <Button
            variant="outline"
            onClick={() => void toggleTorch()}
            aria-pressed={torch}
          >
            <Flashlight size={18} />
            {torch ? "Desligar luz" : "Acender luz"}
          </Button>
        )}
        {!busy && cameras.length > 1 && (
          <label>
            Câmera
            <select
              value={camera}
              onChange={(e) => {
                setCamera(e.target.value);
                if (active) void start(e.target.value);
              }}
            >
              <option value="">Seleção automática (preferir traseira)</option>
              {cameras.map((device, index) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {device.label || `Câmera ${index + 1}`}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {(active || busy) && (
        <p role="status">
          {phase === "resolving"
            ? "Consultando registro…"
            : phase === "photo"
              ? "Preparando leitura da foto…"
              : phase === "starting"
                ? "Preparando leitura…"
                : "Câmera ativa. Aguardando uma etiqueta legível."}
        </p>
      )}
      {cameraNote && <p className="fine-print">{cameraNote}</p>}
      <div className="scanner-photos">
        {["Fotografar etiqueta", "Ler foto da galeria"].map((name, index) => (
          <label key={name}>
            {name}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
              capture={index === 0 ? "environment" : undefined}
              disabled={!ready || busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.currentTarget.value = "";
                void readPhoto(file);
              }}
            />
          </label>
        ))}
      </div>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void resolveCode(
            String(new FormData(e.currentTarget).get("code") || ""),
          );
        }}
      >
        <label>
          Código patrimonial, P/N, S/N ou endereço da etiqueta
          <input
            name="code"
            required
            maxLength={500}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            disabled={busy}
          />
        </label>
        <p className="fine-print">
          Leitor físico: selecione o campo acima, faça a leitura e pressione
          Enter. A busca é exata e preserva zeros à esquerda.
        </p>
        <Button variant="outline" disabled={!ready || busy}>
          <Keyboard size={18} /> Buscar código informado
        </Button>
      </form>
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="scanner-notice">
          {result?.matches.length === 1 && <CheckCircle2 size={20} />} {notice}
        </p>
      )}
      {result && (
        <div className="scanner-results" aria-label="Registros identificados">
          {result.matches.map((match) => (
            <article className="scanner-result" key={match.entity + match.id}>
              <span className="eyebrow">{resources[match.entity].title}</span>
              <h3>{match.title}</h3>
              <dl>
                {match.details.map((detail) => (
                  <div key={detail.label}>
                    <dt>{detail.label}</dt>
                    <dd>{detail.value}</dd>
                  </div>
                ))}
              </dl>
              <Link className="button primary" href={match.href}>
                Abrir ficha
              </Link>
            </article>
          ))}
          {result.truncated && (
            <p>
              Exibindo os primeiros 20 registros. Use o QR Code da ficha para
              identificar o registro sem ambiguidade.
            </p>
          )}
        </div>
      )}
      <p className="fine-print">
        QR Code, Code 128, Code 39, EAN-13 e Data Matrix, entre outros. Uma
        leitura nunca movimenta estoque ou ferramentas. Histórico, localização e
        operações ficam na ficha, com as confirmações existentes.
      </p>
    </section>
  );
}
