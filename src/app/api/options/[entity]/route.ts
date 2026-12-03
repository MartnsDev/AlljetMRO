import { NextResponse } from "next/server";
import { session } from "@/lib/server/auth";
import { options } from "@/lib/server/queries";
import { failure } from "@/lib/server/errors";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ entity: string }> },
) {
  try {
    await session();
    return NextResponse.json(
      {
        data: await options(
          (await params).entity,
          new URL(request.url).searchParams.get("active") === "true",
        ),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return failure(e);
  }
}
