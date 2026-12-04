import "server-only";
import { session } from "./auth";
import { db } from "./db";
import type { Row } from "./queries";
import {
  inventoryPage,
  type InventoryLot,
  type InventoryItem,
} from "../domain/inventory";
const itemColumns =
  "id,count_id,lot_id,expected,counted,reconciled,version,lot_version";
const lotColumns =
  "id,catalog_id,code,quantity,reserved,version,location_id,archived_at";
const unavailable = (error: { code?: string; message?: string } | null) =>
  error?.code === "42703" ||
  (error?.code === "PGRST204" && error.message?.includes("lot_version"));
async function lotLabels(lots: InventoryLot[]) {
  if (!lots.length) return lots;
  const { data, error } = await db()
    .from("part_catalog")
    .select("id,part_number,manufacturer")
    .in("id", [...new Set(lots.map((lot) => lot.catalog_id))]);
  if (error) throw error;
  return lots.map((lot) => {
    const catalog = data?.find((row) => row.id === lot.catalog_id);
    return {
      ...lot,
      part_number: catalog?.part_number,
      manufacturer: catalog?.manufacturer,
    };
  });
}
export async function inventoryContext(
  count: Row,
  raw: { lots_page?: unknown; items_page?: unknown },
) {
  await session();
  const client = db(),
    lotsPage = inventoryPage(raw.lots_page),
    itemsPage = inventoryPage(raw.items_page);
  const [items, lots, location, pending] = await Promise.all([
    client
      .from("physical_count_items")
      .select(itemColumns, { count: "exact" })
      .eq("count_id", count.id)
      .is("archived_at", null)
      .order("reconciled")
      .order("created_at")
      .order("id")
      .range((itemsPage - 1) * 25, itemsPage * 25 - 1),
    client
      .from("stock_lots")
      .select(lotColumns, { count: "exact" })
      .eq("location_id", count.location_id)
      .is("archived_at", null)
      .order("code")
      .order("id")
      .range((lotsPage - 1) * 25, lotsPage * 25 - 1),
    client
      .from("locations")
      .select("active,archived_at")
      .eq("id", count.location_id)
      .maybeSingle(),
    client
      .from("physical_count_items")
      .select("id", { count: "exact", head: true })
      .eq("count_id", count.id)
      .eq("reconciled", false)
      .is("archived_at", null),
  ]);
  if (unavailable(items.error)) return { available: false as const };
  for (const result of [items, lots, location, pending])
    if (result.error) throw result.error;
  const itemRows = (items.data ?? []) as InventoryItem[];
  const related = itemRows.length
    ? await client
        .from("stock_lots")
        .select(lotColumns)
        .in(
          "id",
          itemRows.map((item) => item.lot_id),
        )
    : { data: [], error: null };
  if (related.error) throw related.error;
  const allLots = await lotLabels([
    ...new Map(
      [...(lots.data ?? []), ...(related.data ?? [])].map((lot) => [
        lot.id,
        lot as InventoryLot,
      ]),
    ).values(),
  ]);
  // Determine existing counts for the whole displayed lot page, independently of item pagination.
  const known = lots.data?.length
    ? await client
        .from("physical_count_items")
        .select("lot_id")
        .eq("count_id", count.id)
        .in(
          "lot_id",
          lots.data.map((lot) => lot.id),
        )
    : { data: [], error: null };
  if (known.error) throw known.error;
  return {
    available: true as const,
    locationActive: Boolean(
      location.data?.active && !location.data.archived_at,
    ),
    items: itemRows,
    lots: (lots.data ?? []).map((lot) =>
      allLots.find((row) => row.id === lot.id)!,
    ),
    allLots,
    countedLotIds: (known.data ?? []).map((row) => row.lot_id),
    totalItems: items.count ?? 0,
    totalLots: lots.count ?? 0,
    pending: pending.count ?? 0,
    lotsPage,
    itemsPage,
  };
}
export async function inventoryItemContext(item: Row) {
  await session();
  if (!Object.hasOwn(item, "lot_version")) return { available: false as const };
  const client = db();
  const [count, lot] = await Promise.all([
    client
      .from("physical_counts")
      .select("id,status,location_id,archived_at")
      .eq("id", item.count_id)
      .maybeSingle(),
    client
      .from("stock_lots")
      .select(lotColumns)
      .eq("id", item.lot_id)
      .maybeSingle(),
  ]);
  if (count.error) throw count.error;
  if (lot.error) throw lot.error;
  if (!count.data) throw Error("NOT_FOUND");
  const location = await client
    .from("locations")
    .select("active,archived_at")
    .eq("id", count.data.location_id)
    .maybeSingle();
  if (location.error) throw location.error;
  return {
    available: true as const,
    count: count.data as {
      id: string;
      status: string;
      location_id: string;
      archived_at: string | null;
    },
    lot: lot.data ? (await lotLabels([lot.data as InventoryLot]))[0] : null,
    locationActive: Boolean(
      location.data?.active && !location.data.archived_at,
    ),
  };
}
