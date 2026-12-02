import { NextResponse } from "next/server";
import { session, limit } from "@/lib/server/auth";
import { failure } from "@/lib/server/errors";
import { parseScanInput } from "@/lib/domain/scan";
import { resolveScan } from "@/lib/server/scan";
export async function GET(request: Request) {
  try {
    const s = await session();
    await limit("scan", s.device_id);
    const url = new URL(request.url);
    const codes = url.searchParams.getAll("code");
    if (codes.length !== 1) throw Error("INVALID_SCAN");
    const input = parseScanInput(codes[0], url.origin);
    return NextResponse.json(
      await resolveScan(
        input,
        AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
      ),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return failure(error);
  }
}
