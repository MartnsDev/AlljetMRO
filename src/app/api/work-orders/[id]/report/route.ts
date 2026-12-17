import { NextResponse } from "next/server";
import { session, requireElevation, limit } from "@/lib/server/auth";
import { audit } from "@/lib/server/audit";
import { failure } from "@/lib/server/errors";
import { workOrderReport } from "@/lib/server/work-order-report";
import { reportPage, workOrderPDF } from "@/lib/domain/work-order-report";
import { company } from "@/lib/company";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await session();
    requireElevation(actor);
    await limit("export", actor.device_id);
    const { id } = await context.params;
    const report = await workOrderReport(
      id,
      reportPage(new URL(request.url).searchParams),
    );
    const bytes = await workOrderPDF(report);
    const current = await session();
    requireElevation(current);
    if (current.id !== actor.id) throw Error("UNAUTHORIZED");
    await audit("export", actor.id, "work_orders", id, "success", true);
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          'attachment; filename="' +
          company.downloadPrefix +
          "-os-" +
          report.number +
          "-p" +
          report.page +
          '.pdf"',
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
