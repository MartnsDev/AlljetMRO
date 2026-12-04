import "server-only";
import { db } from "./db";
import type { Command } from "../domain/commands";
export async function requireInventoryAvailable(command: Command) {
  if (
    command.entity !== "physical_counts" &&
    ![
      "inventory_count",
      "inventory_recount",
      "inventory_reconcile",
      "inventory_close",
    ].includes(command.action)
  )
    return;
  const { error } = await db()
    .from("physical_count_items")
    .select("lot_version")
    .limit(0);
  if (!error) return;
  if (
    error.code === "42703" ||
    (error.code === "PGRST204" && error.message.includes("lot_version"))
  )
    throw Error("INVENTORY_UNAVAILABLE");
  throw error;
}
