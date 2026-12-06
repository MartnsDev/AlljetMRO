import { validateComponentImage } from "@/lib/server/component-image";
import { formBody } from "@/lib/server/request";
import { NextResponse } from "next/server";
import { z } from "zod";
import { session, sameOrigin, limit } from "@/lib/server/auth";
import { db, rpc, securityBoundaryReady } from "@/lib/server/db";
import { failure } from "@/lib/server/errors";
import { parseCommand } from "@/lib/domain/commands";
import { digest, operationHash, token } from "@/lib/domain/security";
import { createHash } from "node:crypto";
import { fileType, validExtension } from "@/lib/domain/files";
export async function POST(request: Request) {
  let objectPath: string | undefined;
  let operationAttempted = false;
  try {
    sameOrigin(request);
    const s = await session();
    await limit("upload", s.device_id);
    if (!(await securityBoundaryReady())) throw Error("DOCUMENTS_UNAVAILABLE");
    if (Number(request.headers.get("content-length")) > 4500000)
      throw new Error("INVALID_OPERATION");
    const form = await formBody(request, 4500000);
    const file = form.get("file");
    if (!(file instanceof File) || file.size > 4194304 || file.size === 0)
      throw new Error("INVALID_OPERATION");
    const p = z
      .object({
        operation_id: z.uuid(),
        confirmation_id: z.uuid(),
        command: z.unknown(),
      })
      .strict()
      .parse(JSON.parse(String(form.get("payload"))));
    const command = parseCommand(p.command);
    if (!["document_version", "component_photo"].includes(command.action))
      throw new Error("INVALID_OPERATION");
    const bytes = Buffer.from(await file.arrayBuffer()),
      mime = fileType(bytes);
    const sha = createHash("sha256").update(bytes).digest("hex");
    if (
      !mime ||
      !validExtension(file.name, mime) ||
      command.data?.sha256 !== sha ||
      command.data?.mime_type !== mime ||
      command.data?.size_bytes !== bytes.length
    )
      throw new Error("INVALID_OPERATION");
    if (command.action === "component_photo")
      await validateComponentImage(bytes);
    const hash = operationHash({ operation_id: p.operation_id, command });
    // A retried upload must acknowledge the committed version, without uploading again.
    const { data: previous, error: previousError } = await db()
      .from("operation_results")
      .select("session_id,operation_hash")
      .eq("id", p.operation_id)
      .maybeSingle();
    if (previousError) throw previousError;
    if (previous) {
      if (previous.session_id !== s.id || previous.operation_hash !== hash)
        throw new Error("FORBIDDEN");
      return NextResponse.json({ ok: true });
    }
    const { data: conf, error: ce } = await db()
      .from("confirmations")
      .select("id")
      .eq("id", p.confirmation_id)
      .eq("session_id", s.id)
      .eq("operation_hash", hash)
      .is("used_at", null)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();
    if (ce || !conf) throw new Error("FORBIDDEN");
    if (command.action === "document_version") {
      const { data: document, error: documentError } = await db()
        .from("documents")
        .select("id,archived_at")
        .eq("id", command.data.document_id)
        .maybeSingle();
      if (documentError) throw documentError;
      if (!document) throw Error("NOT_FOUND");
      if (document.archived_at) throw Error("PART_REFERENCE_INVALID");
    }
    if (command.action === "component_photo") {
      const unit = await db()
        .from("part_instances")
        .select("id,version,archived_at")
        .eq("id", command.data.part_id)
        .maybeSingle();
      if (unit.error) throw unit.error;
      if (!unit.data) throw Error("NOT_FOUND");
      if (unit.data.archived_at || unit.data.version !== command.data.version)
        throw Error("CONFLICT");
      const episode = await db()
        .from("component_installations")
        .select("id")
        .eq("part_id", unit.data.id)
        .is("closed_at", null)
        .maybeSingle();
      if (episode.error) throw episode.error;
      if ((episode.data?.id || null) !== (command.data.installation_id || null))
        throw Error("CONFLICT");
    }
    await rpc("reserve_upload", { p_session: s.id, p_size: bytes.length });
    objectPath = `${command.data.document_id}/${digest(p.operation_id)}/${token()}`;
    const { error: uploadError } = await db()
      .storage.from("operational-documents")
      .upload(objectPath, bytes, { contentType: mime, upsert: false });
    if (uploadError) throw uploadError;
    operationAttempted = true;
    const result = await rpc<{ object_path: string }>("run_operation", {
      p_session: s.id,
      p_confirmation: p.confirmation_id,
      p_operation: p.operation_id,
      p_hash: hash,
      p_command: {
        ...command,
        data: { ...command.data, object_path: objectPath },
      },
    });
    const expectedPrefix = `${command.data.document_id}/${digest(p.operation_id)}/`;
    if (
      typeof result?.object_path !== "string" ||
      !result.object_path.startsWith(expectedPrefix) ||
      !/^[A-Za-z0-9_-]{43}$/.test(
        result.object_path.slice(expectedPrefix.length),
      )
    )
      throw Error("DOCUMENT_UPLOAD_UNCERTAIN");
    if (result.object_path !== objectPath) await removeUnusedObject(objectPath);
    return NextResponse.json({ ok: true });
  } catch (e) {
    // A failed acknowledgement does not prove rollback. Preserve potentially committed bytes.
    if (objectPath && !operationAttempted) await removeUnusedObject(objectPath);
    return failure(operationAttempted ? Error("DOCUMENT_UPLOAD_UNCERTAIN") : e);
  }
}

async function removeUnusedObject(path: string) {
  try {
    const { error } = await db()
      .storage.from("operational-documents")
      .remove([path]);
    if (!error) return;
  } catch {
    /* Preserve the response and keep private paths out of logs. */
  }
  console.warn(JSON.stringify({ event: "document_cleanup_pending" }));
}
