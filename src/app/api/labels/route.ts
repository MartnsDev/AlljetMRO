import { labelEntities } from "@/lib/domain/scan";
import { company } from "@/lib/company";
import { NextResponse } from "next/server";
import { z } from "zod";
import QRCode from "qrcode";
import { session } from "@/lib/server/auth";
import { get } from "@/lib/server/queries";
import { failure } from "@/lib/server/errors";
function escape(s: string) {
  return s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
}
export async function GET(request: Request) {
  try {
    await session();
    const u = new URL(request.url);
    const entity = z.enum(labelEntities).parse(u.searchParams.get("entity")),
      id = z.uuid().parse(u.searchParams.get("id"));
    const width = z.coerce
        .number()
        .min(30)
        .max(200)
        .parse(u.searchParams.get("width") ?? 60),
      height = z.coerce
        .number()
        .min(30)
        .max(200)
        .parse(u.searchParams.get("height") ?? 40);
    const r = await get(entity, id);
    const qr = await QRCode.toDataURL(
      `${process.env.APP_URL}/records/${entity}/${id}`,
      { width: 600, margin: 4, errorCorrectionLevel: "M" },
    );
    const landscape = width >= height * 1.4;
    const qrSize = landscape
      ? Math.min(height - 4, width * 0.52)
      : Math.min(width - 4, height - 13);
    return new NextResponse(
      `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Etiqueta | ${escape(company.systemName)}</title><style>@page{size:${width}mm ${height}mm;margin:2mm}*{box-sizing:border-box}body{font:11px Arial;margin:0;background:white;color:#111}.label{width:${width - 4}mm;height:${height - 4}mm;display:grid;${landscape ? `grid-template-columns:minmax(0,1fr) ${qrSize}mm;align-items:center;gap:1mm` : "grid-template-rows:3mm minmax(0,1fr) 3mm 3mm;justify-items:center"};overflow:hidden}.brand{width:100%;max-width:30mm;height:${landscape ? 6 : 3}mm;object-fit:contain}.qr{width:${qrSize}mm;height:${qrSize}mm;max-width:100%;object-fit:contain;${landscape ? "grid-column:2;grid-row:1/4" : "grid-row:2"}}strong,span{display:block;max-width:100%;overflow:hidden;overflow-wrap:anywhere;${landscape ? "max-height:12mm" : "white-space:nowrap;text-overflow:ellipsis;height:3mm;font-size:9px"}}.name{font-size:9px}</style><main class="label"><img class="brand" src="${escape(company.logo)}" alt="${escape(company.name)}"><img class="qr" src="${qr}" alt="QR Code da ficha autenticada"><strong title="${escape(String(r.code ?? r.serial_number ?? r.part_number ?? r.name ?? ""))}">${escape(String(r.code ?? r.serial_number ?? r.part_number ?? r.name ?? ""))}</strong><span class="name" title="${escape(String(r.name ?? company.systemName))}">${escape(String(r.name ?? company.systemName))}</span></main></html>`,
      {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (e) {
    return failure(e);
  }
}
