import "server-only";
import sharp from "sharp";
// Browser compression bounds photos to 3000 px per side. Decode the original bytes
// with the same pixel budget; magic bytes alone do not validate an image.
export async function validateComponentImage(bytes: Buffer) {
  try {
    const image = sharp(bytes, {
      limitInputPixels: 9_000_000,
      failOn: "warning",
    });
    const info = await image.metadata();
    if (
      !["jpeg", "png"].includes(info.format || "") ||
      !info.width ||
      !info.height ||
      (info.pages || 1) > 1
    )
      throw Error("INVALID_OPERATION");
    await image.resize(1, 1, { fit: "inside" }).png().toBuffer();
  } catch {
    throw Error("INVALID_OPERATION");
  }
}
