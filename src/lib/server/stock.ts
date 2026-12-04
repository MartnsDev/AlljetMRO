import "server-only";
import { session } from "./auth";
import { db } from "./db";
import type { Row } from "./queries";
import type { StockContext } from "../domain/stock";
export async function stockContext(lot: Row): Promise<StockContext> {
  await session();
  const client = db();
  const [location, catalog, reservations] = await Promise.all([
    client
      .from("locations")
      .select("active,archived_at")
      .eq("id", lot.location_id)
      .maybeSingle(),
    client
      .from("part_catalog")
      .select("archived_at")
      .eq("id", lot.catalog_id)
      .maybeSingle(),
    client
      .from("stock_reservations")
      .select("id,quantity,purpose")
      .eq("lot_id", lot.id)
      .eq("status", "active")
      .is("archived_at", null)
      .order("created_at", { ascending: true })
      .limit(201),
  ]);
  for (const result of [location, catalog, reservations])
    if (result.error) throw result.error;
  return {
    locationActive: Boolean(
      location.data?.active && !location.data.archived_at,
    ),
    catalogActive: Boolean(catalog.data && !catalog.data.archived_at),
    reservations: (reservations.data ?? [])
      .slice(0, 200)
      .map((r) => ({ ...r, quantity: Number(r.quantity) })),
    reservationsTruncated: (reservations.data?.length ?? 0) > 200,
  };
}
