import "server-only";
import { session } from "./auth";
import { db } from "./db";
import type { Row } from "./queries";
import type { ToolCustody } from "../domain/tool-custody";
import { label } from "../domain/resources";
export async function toolCustody(tool: Row): Promise<ToolCustody> {
  await session();
  const client = db();
  const [loan, discrepancies, kit, location, calibration] = await Promise.all([
    client
      .from("tool_checkouts")
      .select(
        "id,created_at,due_at,destination,mechanics(name),aircraft(registration)",
      )
      .eq("tool_id", tool.id)
      .is("returned_at", null)
      .maybeSingle(),
    client
      .from("tool_discrepancies")
      .select("id", { count: "exact", head: true })
      .eq("tool_id", tool.id)
      .neq("status", "resolved"),
    client.from("tool_kit_items").select("id").eq("tool_id", tool.id).limit(1),
    client
      .from("locations")
      .select("active,archived_at")
      .eq("id", tool.location_id)
      .maybeSingle(),
    client
      .from("tool_calibrations")
      .select("result,due_at")
      .eq("tool_id", tool.id)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  for (const response of [loan, discrepancies, kit, location, calibration])
    if (response.error)
      throw Error("Não foi possível conferir a guarda da ferramenta.");
  const reasons: string[] = [];
  if (tool.archived_at) reasons.push("Cadastro arquivado.");
  if (loan.data)
    reasons.push(
      "Há uma retirada em aberto. Registre a devolução antes de retirar novamente.",
    );
  if (tool.status !== "available")
    reasons.push(`Situação atual: ${label(tool.status)}.`);
  if (kit.data?.length)
    reasons.push(
      "Esta ferramenta pertence a um kit. Use a conferência e retirada do kit.",
    );
  if (discrepancies.count)
    reasons.push("Há ocorrências pendentes. Resolva-as antes da liberação.");
  if (!location.data?.active || location.data.archived_at)
    reasons.push("O local de guarda está inativo, arquivado ou indisponível.");
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
  if (
    tool.calibration_required &&
    (!tool.calibration_due || String(tool.calibration_due) < today)
  )
    reasons.push("A calibração está vencida ou não foi informada.");
  if (
    tool.calibration_required &&
    (calibration.data?.result !== "accepted" ||
      !calibration.data?.due_at ||
      calibration.data.due_at < today)
  )
    reasons.push("Não há uma última calibração aceita e dentro do prazo.");
  if (tool.status === "in_use" && !loan.data)
    reasons.push(
      "Não foi localizada uma retirada em aberto. Confira o histórico antes de corrigir o cadastro.",
    );
  const current = loan.data as unknown as null | {
    id: string;
    created_at: string;
    due_at: string | null;
    destination: string;
    mechanics: { name: string } | null;
    aircraft: { registration: string } | null;
  };
  return {
    inKit: Boolean(kit.data?.length),
    blockedReasons: reasons,
    checkout: current
      ? {
          id: current.id,
          createdAt: current.created_at,
          dueAt: current.due_at,
          destination: current.destination,
          mechanic: current.mechanics?.name ?? "Responsável não localizado",
          aircraft: current.aircraft?.registration ?? null,
        }
      : null,
  };
}
