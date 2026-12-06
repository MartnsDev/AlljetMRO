import { NextResponse } from "next/server";
import { componentList } from "@/lib/server/components";
import { failure } from "@/lib/server/errors";
export async function GET(request: Request) {
  try {
    const p = new URL(request.url).searchParams;
    const data = await componentList({
      q: p.get("q") || "",
      page: p.get("page") || "1",
      state: "stock",
    });
    return NextResponse.json(data, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    return failure(e);
  }
}
