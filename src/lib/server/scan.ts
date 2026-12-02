import "server-only";
import { db } from "./db";
import {
  exactScanPattern,
  type LabelEntity,
  type ScanInput,
  type ScanMatch,
  type ScanResult,
} from "../domain/scan";
import { label } from "../domain/resources";
const definitions = {
  tools: {
    columns:
      "id,name,code,serial_number,status,calibration_required,calibration_due,archived_at,locations(name,code)",
    keys: ["code", "serial_number"],
  },
  tool_kits: { columns: "id,name,code,archived_at", keys: ["code"] },
  locations: { columns: "id,name,code,active,archived_at", keys: ["code"] },
  part_instances: {
    columns:
      "id,serial_number,condition,documentation,logistics,archived_at,part_catalog(name,part_number),locations(name,code),aircraft(registration)",
    keys: ["serial_number"],
  },
  stock_lots: {
    columns:
      "id,code,quantity,reserved,condition,documentation,expires_at,archived_at,part_catalog(name,part_number),locations(name,code)",
    keys: ["code"],
  },
  part_catalog: {
    columns: "id,name,part_number,manufacturer,unit,archived_at",
    keys: ["part_number"],
  },
} as const;
type Data = Record<string, unknown>;
function relation(value: unknown): Data {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Data)
    : {};
}
function summarize(entity: LabelEntity, row: Data): ScanMatch {
  const catalog = relation(row.part_catalog),
    location = relation(row.locations),
    aircraft = relation(row.aircraft);
  const details: ScanMatch["details"] = [];
  const add = (name: string, value: unknown) => {
    if (value !== undefined && value !== null && value !== "")
      details.push({ label: name, value: String(value) });
  };
  add("Código", row.code);
  add("P/N", row.part_number ?? catalog.part_number);
  add("S/N", row.serial_number);
  add("Fabricante", row.manufacturer);
  add("Unidade", row.unit);
  add(
    "Localização",
    location.name
      ? `${location.name}${location.code ? " · " + location.code : ""}`
      : undefined,
  );
  add("Aeronave", aircraft.registration);
  for (const [key, name] of [
    ["status", "Situação"],
    ["condition", "Condição"],
    ["documentation", "Documentação"],
    ["logistics", "Localização logística"],
  ])
    if (row[key]) add(name, label(row[key]));
  if (entity === "tools" && row.calibration_required) {
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
    }).format(new Date());
    add(
      "Calibração",
      !row.calibration_due
        ? "Não informada"
        : String(row.calibration_due) < today
          ? "Vencida"
          : "Dentro do prazo",
    );
  }
  if (entity === "stock_lots") {
    add("Saldo físico", row.quantity);
    add("Reservado", row.reserved);
    if (
      Number.isFinite(Number(row.quantity)) &&
      Number.isFinite(Number(row.reserved))
    )
      add("Saldo não reservado", Number(row.quantity) - Number(row.reserved));
    add("Validade", row.expires_at);
  }
  if (entity === "locations") add("Situação", row.active ? "Ativa" : "Inativa");
  if (row.archived_at) add("Cadastro", "Arquivado — consulte o histórico");
  return {
    entity,
    id: String(row.id),
    title: String(
      row.name ??
        catalog.name ??
        row.serial_number ??
        row.code ??
        row.part_number ??
        row.id,
    ),
    href: `/records/${entity}/${row.id}`,
    details,
  };
}
// Called only after session verification in the route. No mutations, RPCs or photo storage.
export async function resolveScan(
  input: ScanInput,
  signal?: AbortSignal,
): Promise<ScanResult> {
  const client = db();
  const run = async (
    entity: LabelEntity,
    key: string,
    value: string,
    byId = false,
  ) => {
    let query = client
      .from(entity)
      .select(definitions[entity].columns)
      .limit(21);
    query = byId
      ? query.eq("id", value)
      : query.ilike(key, exactScanPattern(value)).is("archived_at", null);
    const { data, error } = await query.abortSignal(
      signal ?? AbortSignal.timeout(10000),
    );
    if (error) throw Error("SCAN_UNAVAILABLE");
    return (data ?? []).map((row) => summarize(entity, row as unknown as Data));
  };
  const groups =
    input.kind === "record"
      ? [await run(input.entity, "id", input.id, true)]
      : await Promise.all(
          (Object.keys(definitions) as LabelEntity[]).flatMap((entity) =>
            definitions[entity].keys.map((key) =>
              run(entity, key, input.value),
            ),
          ),
        );
  const unique = new Map<string, ScanMatch>();
  for (const record of groups.flat())
    unique.set(record.entity + ":" + record.id, record);
  return {
    matches: [...unique.values()].slice(0, 20),
    truncated: unique.size > 20,
  };
}
