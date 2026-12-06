import "server-only";
import { z } from "zod";
import { session } from "./auth";
import { db, rpc } from "./db";
import type {
  ComponentPhoto,
  ComponentProfile,
  Installation,
} from "@/lib/domain/components";
const episodeSelect =
  "*,installed_actor:mechanics!component_installations_installed_by_fkey(name),removed_actor:mechanics!component_installations_removed_by_fkey(name)";
export type ComponentRow = {
  id: string;
  version: number;
  name: string;
  serial_number: string;
  part_number: string;
  manufacturer: string | null;
  category: string | null;
  system: string | null;
  subsystem: string | null;
  ata: string | null;
  internal_code: string | null;
  model: string | null;
  position: string | null;
  location: string | null;
  registration: string | null;
  condition: string;
  documentation: string;
  logistics: string;
  aircraft_id: string | null;
  installation_id: string | null;
  installed_at: string | null;
  registered_at: string | null;
  legacy: boolean | null;
  photo_version_id: string | null;
  created_at: string;
};
export type ComponentQuery = {
  q?: string;
  state?: string;
  page?: string;
  group?: string;
  view?: string;
};
export async function componentsReady() {
  await session();
  const { error } = await db()
    .from("component_installations")
    .select("id")
    .limit(0);
  if (!error) return true;
  if (["42P01", "PGRST205"].includes(error.code)) return false;
  throw error;
}
export async function componentList(
  query: ComponentQuery = {},
  aircraft?: string,
) {
  await session();
  if (aircraft) z.uuid().parse(aircraft);
  query = Object.fromEntries(
    Object.entries(query).filter(([, v]) => typeof v === "string"),
  );
  const page = Math.max(
    1,
    Math.min(10000, Number.parseInt(query.page || "1", 10) || 1),
  );
  const data = await rpc<{ rows: ComponentRow[]; count: number }>(
    "list_components",
    {
      p_aircraft: aircraft || null,
      p_q: (query.q || "").slice(0, 100),
      p_state: ["all", "removed", "stock"].includes(query.state || "")
        ? query.state
        : "installed",
      p_page: page,
      p_group: ["system", "ata", "category", "position"].includes(
        query.group || "",
      )
        ? query.group
        : "system",
    },
  );
  return { ...data, page };
}
export async function componentData(partId: string, historyPage = 1) {
  await session();
  z.uuid().parse(partId);
  const page = Math.max(1, Math.min(10000, Math.floor(historyPage) || 1));
  const client = db();
  const [profile, episodes, photos, events] = await Promise.all([
    client
      .from("component_profiles")
      .select("*")
      .eq("id", partId)
      .maybeSingle(),
    client
      .from("component_installations")
      .select(episodeSelect)
      .eq("part_id", partId)
      .order("created_at", { ascending: false })
      .range((page - 1) * 25, page * 25 - 1),
    client
      .from("component_photos")
      .select(
        "id,version,part_id,installation_id,caption,kind,created_at,mechanics(name),document_versions(id,scan_status)",
      )
      .eq("part_id", partId)
      .order("created_at", { ascending: false })
      .range((page - 1) * 25, page * 25 - 1),
    client
      .from("audit_events")
      .select(
        "id,entity,action,created_at,reason,responsavel_declarado,before_data,after_data,operation_id",
      )
      .or(
        `entity_id.eq.${partId},after_data->>part_id.eq.${partId},after_data->>entity_id.eq.${partId}`,
      )
      .in("entity", [
        "part_instances",
        "component_profiles",
        "component_installations",
        "component_photos",
        "document_links",
      ])
      .order("created_at", { ascending: false })
      .range((page - 1) * 50, page * 50 - 1),
  ]);
  for (const r of [profile, episodes, photos, events])
    if (r.error) throw r.error;
  // Current episode is fetched independently of the history pagination.
  const current = await client
    .from("component_installations")
    .select(episodeSelect)
    .eq("part_id", partId)
    .is("closed_at", null)
    .maybeSingle();
  if (current.error) throw current.error;
  const operationIds = [
    ...new Set((events.data || []).map((e) => e.operation_id)),
  ];
  const operations = operationIds.length
    ? await client
        .from("operation_results")
        .select("id,result")
        .in("id", operationIds)
    : { data: [], error: null };
  if (operations.error) throw operations.error;
  const replacements = new Set(
    (operations.data || [])
      .filter((o) => typeof o.result?.replacement_id === "string")
      .map((o) => o.id),
  );
  const timeline = (events.data || []).map((e) => {
    let event_name = (
      {
        part_instances: "Movimentação / situação da unidade",
        component_profiles: "Dados do componente",
        component_photos:
          e.action === "INSERT"
            ? "Atualização fotográfica"
            : "Correção da descrição fotográfica",
        document_links: e.after_data?.archived_at
          ? "Vínculo documental arquivado"
          : "Documento vinculado",
      } as Record<string, string>
    )[e.entity];
    if (e.entity === "component_installations")
      event_name =
        e.action === "INSERT"
          ? "Instalação registrada"
          : e.after_data?.closed_at
            ? replacements.has(e.operation_id)
              ? "Substituição registrada"
              : "Remoção registrada"
            : "Fotografia principal atualizada";
    return { ...e, event_name };
  });
  return {
    profile: (profile.data || {}) as ComponentProfile,
    current: current.data as Installation | null,
    episodes: (episodes.data || []) as Installation[],
    photos: (photos.data || []) as unknown as ComponentPhoto[],
    events: timeline,
    page,
  };
}
export async function positionHistory(
  aircraft: string,
  position: string,
  page = 1,
) {
  await session();
  z.uuid().parse(aircraft);
  const start = (Math.max(1, Math.min(10000, Math.floor(page) || 1)) - 1) * 25;
  let query = db()
    .from("component_installations")
    .select(episodeSelect)
    .eq("aircraft_id", aircraft);
  const positionKey = position.trim().toLowerCase().slice(0, 200);
  query = positionKey
    ? query.eq("position_key", positionKey)
    : query.or("position.is.null,position_key.eq.");
  const r = await query
    .order("created_at", { ascending: false })
    .range(start, start + 24);
  if (r.error) throw r.error;
  const episodes = (r.data || []) as Installation[];
  const photos = episodes.length
    ? await db()
        .from("component_photos")
        .select(
          "id,version,part_id,installation_id,caption,kind,created_at,mechanics(name),document_versions(id,scan_status)",
        )
        .in(
          "installation_id",
          episodes.map((e) => e.id),
        )
        .order("created_at", { ascending: false })
        .limit(200)
    : { data: [], error: null };
  if (photos.error) throw photos.error;
  return {
    episodes,
    photos: (photos.data || []) as unknown as ComponentPhoto[],
  };
}
