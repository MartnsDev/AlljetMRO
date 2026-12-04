import "server-only";
import { session } from "./auth";
import { rpc } from "./db";
import { readPartQuery, type PartIdentity } from "../domain/part-identity";
export async function findPartIdentity(
  input: ReturnType<typeof readPartQuery>,
): Promise<PartIdentity> {
  await session();
  return rpc<PartIdentity>("find_part_identity", {
    p_part_number: input.pn || null,
    p_serial_number: input.sn || null,
    p_catalog: input.catalogId || null,
  });
}
