import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePartTracking } from "@/lib/server/part-tracking";
import { rpc } from "@/lib/server/db";
import { failure } from "@/lib/server/errors";
export async function GET(request: Request) {
  try {
    await requirePartTracking();
    const params = new URL(request.url).searchParams;
    const q = z
      .string()
      .trim()
      .max(100)
      .parse(params.get("q") ?? "");
    const page = z.coerce
      .number()
      .int()
      .min(1)
      .max(10000)
      .parse(params.get("page") ?? 1);
    const data = await rpc("part_location_options", { p_q: q, p_page: page });
    return NextResponse.json(
      { data },
      {
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  } catch (error) {
    return failure(error);
  }
}
