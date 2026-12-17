import { NextResponse } from "next/server";
import { z } from "zod";
import { createHash } from "node:crypto";
import { session, sameOrigin, limit } from "@/lib/server/auth";
import { db, rpc } from "@/lib/server/db";
import { failure } from "@/lib/server/errors";
import { formBody } from "@/lib/server/request";
import { requirePartTracking } from "@/lib/server/part-tracking";
import { validateComponentImage } from "@/lib/server/component-image";
import { parseCommand } from "@/lib/domain/commands";
import { fileType, validExtension } from "@/lib/domain/files";
import { digest, token, operationHash } from "@/lib/domain/security";
import type { PartPhotoManifest } from "@/lib/domain/part-tracking";
type Stored = { id: string; version: number; object_paths: string[] };
function publicResult(data: Stored) {
  return { id: data.id, version: data.version };
}
async function removeUnused(paths: string[]) {
  for (const path of paths) {
    try {
      await db().storage.from("operational-documents").remove([path]);
    } catch {}
  }
}
export async function POST(request: Request) {
  const uploaded: string[] = [];
  let attempted = false;
  try {
    sameOrigin(request);
    const actor = await session();
    await limit("upload", actor.device_id);
    await requirePartTracking();
    const form = await formBody(request, 4500000);
    const payload = z
      .object({
        operation_id: z.uuid(),
        confirmation_id: z.uuid(),
        command: z.unknown(),
      })
      .strict()
      .parse(JSON.parse(String(form.get("payload"))));
    const command = parseCommand(payload.command);
    if (!["part_register", "part_location_update"].includes(command.action))
      throw Error("INVALID_OPERATION");
    const manifest = command.data!.photos as PartPhotoManifest[];
    const hash = operationHash({ operation_id: payload.operation_id, command });
    const previous = await db()
      .from("operation_results")
      .select("session_id,operation_hash,result")
      .eq("id", payload.operation_id)
      .maybeSingle();
    if (previous.error) throw previous.error;
    if (previous.data) {
      if (
        previous.data.session_id !== actor.id ||
        previous.data.operation_hash !== hash
      )
        throw Error("FORBIDDEN");
      return NextResponse.json({
        ok: true,
        data: publicResult(previous.data.result as Stored),
      });
    }
    const confirmation = await db()
      .from("confirmations")
      .select("id,mechanic_id")
      .eq("id", payload.confirmation_id)
      .eq("session_id", actor.id)
      .eq("operation_hash", hash)
      .is("used_at", null)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();
    if (
      confirmation.error ||
      !confirmation.data ||
      confirmation.data.mechanic_id !== actor.mechanic_id
    )
      throw Error("FORBIDDEN");
    if (command.action === "part_location_update") {
      const unit = await db()
        .from("part_instances")
        .select("id,version,archived_at,logistics")
        .eq("id", command.data!.part_id)
        .maybeSingle();
      if (unit.error) throw unit.error;
      if (!unit.data) throw Error("NOT_FOUND");
      if (unit.data.version !== command.data!.version || unit.data.archived_at)
        throw Error("CONFLICT");
      if (["external", "transit"].includes(unit.data.logistics))
        throw Error("PART_EXTERNAL_CUSTODY");
    }
    const files: { bytes: Buffer; meta: PartPhotoManifest }[] = [];
    let total = 0;
    for (const [index, meta] of manifest.entries()) {
      const file = form.get("file" + index);
      if (
        !(file instanceof File) ||
        file.size !== meta.size_bytes ||
        file.size > 1048576 ||
        !validExtension(file.name, meta.mime_type)
      )
        throw Error("INVALID_OPERATION");
      const bytes = Buffer.from(await file.arrayBuffer());
      if (
        fileType(bytes) !== meta.mime_type ||
        createHash("sha256").update(bytes).digest("hex") !== meta.sha256
      )
        throw Error("INVALID_OPERATION");
      await validateComponentImage(bytes);
      total += bytes.length;
      files.push({ bytes, meta });
    }
    if (
      total > 4194304 ||
      [...form.keys()].some(
        (key) =>
          key !== "payload" &&
          !manifest.some((_, index) => key === "file" + index),
      ) ||
      form.getAll("payload").length !== 1
    )
      throw Error("INVALID_OPERATION");
    for (let index = 0; index < manifest.length; index++)
      if (form.getAll("file" + index).length !== 1)
        throw Error("INVALID_OPERATION");
    const stored = [];
    for (const { bytes, meta } of files) {
      await rpc("reserve_upload", {
        p_session: actor.id,
        p_size: bytes.length,
      });
      const path =
        meta.document_id + "/" + digest(payload.operation_id) + "/" + token();
      uploaded.push(path);
      const result = await db()
        .storage.from("operational-documents")
        .upload(path, bytes, { contentType: meta.mime_type, upsert: false });
      if (result.error) throw result.error;
      stored.push({ ...meta, object_path: path });
    }
    attempted = true;
    const result = await rpc<Stored>("run_operation", {
      p_session: actor.id,
      p_confirmation: payload.confirmation_id,
      p_operation: payload.operation_id,
      p_hash: hash,
      p_command: { ...command, data: { ...command.data, photos: stored } },
    });
    if (
      !z.uuid().safeParse(result?.id).success ||
      !Array.isArray(result.object_paths) ||
      result.object_paths.length !== manifest.length ||
      result.object_paths.some(
        (path, index) =>
          !new RegExp(
            "^" +
              manifest[index].document_id +
              "/" +
              digest(payload.operation_id) +
              "/[A-Za-z0-9_-]{43}$",
          ).test(path),
      )
    )
      throw Error("DOCUMENT_UPLOAD_UNCERTAIN");
    await removeUnused(
      uploaded.filter((path) => !result.object_paths.includes(path)),
    );
    return NextResponse.json({ ok: true, data: publicResult(result) });
  } catch (error) {
    if (!attempted) await removeUnused(uploaded);
    return failure(attempted ? Error("DOCUMENT_UPLOAD_UNCERTAIN") : error);
  }
}
