import "server-only";
import { z } from "zod";
import { db, rpc } from "./db";
import { session } from "./auth";
import type {
  TrackedSnapshot,
  PartRevision,
  PartRevisionDetail,
} from "../domain/part-tracking";
import type { ComponentRow } from "./components";
export async function partTrackingReady() {
  await session();
  const { data, error } = await db().rpc("part_tracking_version");
  if (!error) return data === 1;
  if (["PGRST202", "42883"].includes(error.code)) return false;
  throw error;
}
export async function requirePartTracking() {
  if (!(await partTrackingReady())) throw Error("PART_TRACKING_UNAVAILABLE");
}
export async function trackingData(
  id: string,
  historyPage = 1,
  revision?: number,
) {
  await requirePartTracking();
  z.uuid().parse(id);
  const page = z.number().int().min(1).max(10000).parse(historyPage);
  const [snapshot, history, detail] = await Promise.all([
    rpc<TrackedSnapshot | null>("part_tracking_snapshot", { p_part: id }),
    rpc<{ rows: PartRevision[]; count: number }>("part_revision_list", {
      p_part: id,
      p_page: page,
    }),
    revision
      ? rpc<PartRevisionDetail | null>("part_revision_detail", {
          p_part: id,
          p_revision: z.number().int().positive().parse(revision),
        })
      : null,
  ]);
  if (!snapshot) throw Error("NOT_FOUND");
  return { snapshot, history, detail, page };
}
export type TrackedPartRow = ComponentRow & {
  work_status?: string;
  responsible_name?: string | null;
  linked_registration?: string | null;
  last_updated_at?: string;
  last_actor_name?: string | null;
  photo_status?: string | null;
  photo_created_at?: string | null;
  location_photo_version_id?: string | null;
  location_photo_status?: string | null;
  location_photo_created_at?: string | null;
};
export async function findTrackedParts(q: string, page = 1, aircraft?: string) {
  await requirePartTracking();
  if (aircraft) z.uuid().parse(aircraft);
  return rpc<{ rows: TrackedPartRow[]; count: number }>("list_components", {
    p_q: q.trim().slice(0, 100),
    p_page: z.number().int().min(1).max(10000).parse(page),
    p_state: "all",
    p_group: "recent",
    p_aircraft: aircraft || null,
  });
}
export async function photoStatuses(ids: string[]) {
  await session();
  const unique = [...new Set(ids)];
  const result: Record<string, string> = {};
  for (let index = 0; index < unique.length; index += 100) {
    const { data, error } = await db()
      .from("document_versions")
      .select("id,scan_status")
      .in("id", unique.slice(index, index + 100));
    if (error) throw error;
    for (const row of data ?? []) result[row.id] = row.scan_status;
  }
  return result;
}
