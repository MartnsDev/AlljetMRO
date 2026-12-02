import type { BrowserMultiFormatReader } from "@zxing/browser";
import { decodeQrFrame } from "./qr-frame";
export async function barcodeReader(): Promise<BrowserMultiFormatReader> {
  const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] =
    await Promise.all([import("@zxing/browser"), import("@zxing/library")]);
  const formats = [
    BarcodeFormat.QR_CODE,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.EAN_13,
    BarcodeFormat.DATA_MATRIX,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_93,
    BarcodeFormat.ITF,
    BarcodeFormat.AZTEC,
    BarcodeFormat.PDF_417,
    BarcodeFormat.CODABAR,
  ];
  return new BrowserMultiFormatReader(
    new Map<import("@zxing/library").DecodeHintType, unknown>([
      [DecodeHintType.POSSIBLE_FORMATS, formats],
      [DecodeHintType.TRY_HARDER, true],
    ]),
    {
      delayBetweenScanAttempts: 250,
      delayBetweenScanSuccess: 1500,
      tryPlayVideoTimeout: 10000,
    },
  );
}
export async function readBarcodePhoto(file: File): Promise<string | null> {
  if (
    !file.size ||
    file.size > 20 * 1024 * 1024 ||
    !/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type)
  )
    throw Error("Escolha uma imagem JPEG, PNG, WebP ou HEIC de até 20 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        image.decode(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(Error("IMAGE_TIMEOUT")), 15000);
        }),
      ]);
    } catch {
      throw Error(
        "Não foi possível abrir a foto. Use JPEG ou PNG neste navegador.",
      );
    } finally {
      clearTimeout(timer);
    }
    if (
      !image.naturalWidth ||
      !image.naturalHeight ||
      image.naturalWidth * image.naturalHeight > 48000000
    )
      throw Error("Use uma imagem de até 48 megapixels.");
    const scale = Math.min(
      1,
      2200 / Math.max(image.naturalWidth, image.naturalHeight),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context)
      throw Error("Não foi possível preparar a leitura neste navegador.");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const reader = await barcodeReader();
    try {
      return reader.decodeFromCanvas(canvas).getText();
    } catch (error) {
      const { NotFoundException, ChecksumException, FormatException } =
        await import("@zxing/library");
      if (!(
        error instanceof NotFoundException ||
        error instanceof ChecksumException ||
        error instanceof FormatException
      ))
        throw error;
      return decodeQrFrame(image);
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}
