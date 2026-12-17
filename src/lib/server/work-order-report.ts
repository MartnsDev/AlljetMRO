import "server-only";
import { z } from "zod";
import { db } from "./db";
import { reportPageRows } from "./report-page";
import { session, requireElevation } from "./auth";
import { componentsReady } from "./components";
import { label } from "../domain/resources";
import { dateBR } from "../utils";
import {
  reportPageSize,
  type WorkOrderReport,
} from "../domain/work-order-report";

function relation(input: unknown): Record<string, unknown> {
  return input && typeof input === "object" && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {};
}
function value(input: unknown) {
  return input === null || input === undefined || input === ""
    ? "Não informado"
    : String(input);
}
function enumValue(input: unknown) {
  return input === null || input === undefined || input === ""
    ? "Não informado"
    : label(input);
}
function time(input: unknown) {
  return input ? dateBR(String(input)) : "Não registrado";
}
function physicalDate(input: unknown) {
  return input ? String(input).split("-").reverse().join("/") : "Não informada";
}

export async function workOrderReport(
  id: string,
  page: number,
): Promise<WorkOrderReport> {
  requireElevation(await session());
  z.uuid().parse(id);
  z.number().int().min(1).max(10000).parse(page);
  const client = db();
  const { data: order, error } = await client
    .from("work_orders")
    .select(
      "id,number,name,description,status,priority,created_at,due_at,closed_at,aircraft(registration,model),mechanics(name)",
    )
    .eq("id", id)
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw error;
  if (!order) throw Error("NOT_FOUND");
  const start = (page - 1) * reportPageSize;
  const end = start + reportPageSize - 1;
  const componentsAvailable = await componentsReady();
  function countRows(
    table:
      | "maintenance_tasks"
      | "tool_checkouts"
      | "stock_movements"
      | "document_links"
      | "component_installations",
  ) {
    const count = client
      .from(table)
      .select("id", { count: "exact", head: true });
    if (table === "component_installations")
      return count.or(
        "work_order_id.eq." + id + ",removal_work_order_id.eq." + id,
      );
    if (table === "document_links")
      return count
        .eq("entity", "work_orders")
        .eq("entity_id", id)
        .is("archived_at", null);
    return count.eq("work_order_id", id).is("archived_at", null);
  }
  const [tasks, tools, stock, documents, components] = await Promise.all([
    reportPageRows(
      client
        .from("maintenance_tasks")
        .select("id,name,description,status,priority,due_at,mechanics(name)", {
          count: "exact",
        })
        .eq("work_order_id", id)
        .is("archived_at", null)
        .order("created_at")
        .order("id")
        .range(start, end),
      start,
      () => countRows("maintenance_tasks"),
    ),
    reportPageRows(
      client
        .from("tool_checkouts")
        .select(
          "id,destination,created_at,due_at,returned_at,tools(name,code),mechanics(name)",
          { count: "exact" },
        )
        .eq("work_order_id", id)
        .is("archived_at", null)
        .order("created_at")
        .order("id")
        .range(start, end),
      start,
      () => countRows("tool_checkouts"),
    ),
    reportPageRows(
      client
        .from("stock_movements")
        .select(
          "id,kind,quantity,reason,created_at,stock_lots(code,part_catalog(part_number))",
          { count: "exact" },
        )
        .eq("work_order_id", id)
        .is("archived_at", null)
        .order("created_at")
        .order("id")
        .range(start, end),
      start,
      () => countRows("stock_movements"),
    ),
    reportPageRows(
      client
        .from("document_links")
        .select("id,documents(name,category,expires_at,archived_at)", {
          count: "exact",
        })
        .eq("entity", "work_orders")
        .eq("entity_id", id)
        .is("archived_at", null)
        .order("created_at")
        .order("id")
        .range(start, end),
      start,
      () => countRows("document_links"),
    ),
    componentsAvailable
      ? reportPageRows(
          client
            .from("component_installations")
            .select(
              "id,work_order_id,removal_work_order_id,position,installed_at,removed_at,created_at,installation_snapshot",
              { count: "exact" },
            )
            .or("work_order_id.eq." + id + ",removal_work_order_id.eq." + id)
            .order("created_at")
            .order("id")
            .range(start, end),
          start,
          () => countRows("component_installations"),
        )
      : Promise.resolve({ data: [], count: null, error: null }),
  ]);
  for (const result of [tasks, tools, stock, documents, components])
    if (result.error) throw result.error;
  return {
    number: z
      .string()
      .regex(/^[0-9]+$/)
      .parse(String(order.number)),
    name: order.name,
    generatedAt: new Date().toISOString(),
    page,
    summary: [
      { label: "Estado administrativo", value: enumValue(order.status) },
      { label: "Prioridade", value: enumValue(order.priority) },
      {
        label: "Aeronave",
        value: value(relation(order.aircraft).registration),
      },
      { label: "Modelo", value: value(relation(order.aircraft).model) },
      {
        label: "Responsável informado",
        value: value(relation(order.mechanics).name),
      },
      { label: "Abertura registrada", value: time(order.created_at) },
      { label: "Prazo", value: time(order.due_at) },
      { label: "Encerramento registrado", value: time(order.closed_at) },
      { label: "Descrição", value: value(order.description) },
    ],
    sections: [
      {
        title: "Tarefas da OS",
        total: tasks.count,
        items: (tasks.data ?? []).map((task) => ({
          title: value(task.name),
          lines: [
            "Estado: " +
              enumValue(task.status) +
              " | Prioridade: " +
              enumValue(task.priority),
            "Responsável informado: " + value(relation(task.mechanics).name),
            "Prazo: " + time(task.due_at),
            "Descrição: " + value(task.description),
          ],
        })),
      },
      {
        title: "Ferramentas vinculadas diretamente à OS",
        total: tools.count,
        note: "Retiradas vinculadas somente a tarefas devem ser consultadas nas respectivas fichas.",
        items: (tools.data ?? []).map((checkout) => ({
          title:
            value(relation(checkout.tools).code) +
            " | " +
            value(relation(checkout.tools).name),
          lines: [
            "Responsável informado: " +
              value(relation(checkout.mechanics).name),
            "Destino: " + value(checkout.destination),
            "Retirada registrada: " + time(checkout.created_at),
            "Retorno previsto: " + time(checkout.due_at),
            "Devolução registrada: " + time(checkout.returned_at),
          ],
        })),
      },
      {
        title: "Movimentações de estoque vinculadas diretamente à OS",
        total: stock.count,
        note: "Vínculos exclusivos de tarefas devem ser consultados nas fichas das tarefas.",
        items: (stock.data ?? []).map((movement) => ({
          title:
            enumValue(movement.kind) +
            " | Quantidade: " +
            value(movement.quantity),
          lines: [
            "Lote: " + value(relation(movement.stock_lots).code),
            "P/N: " +
              value(
                relation(relation(movement.stock_lots).part_catalog)
                  .part_number,
              ),
            "Motivo: " + value(movement.reason),
            "Registro: " + time(movement.created_at),
          ],
        })),
      },
      {
        title: "Documentos vinculados à OS",
        total: documents.count,
        note: "Referências documentais; arquivos e fotos permanecem no acesso privado das fichas. O vínculo não atesta validade técnica.",
        items: (documents.data ?? []).map((link) => {
          const document = relation(link.documents);
          return {
            title: value(document.name),
            lines: [
              "Categoria: " + enumValue(document.category),
              "Validade informada: " + physicalDate(document.expires_at),
              "Cadastro: " + (document.archived_at ? "Arquivado" : "Ativo"),
            ],
          };
        }),
      },
      {
        title: "Componentes com instalação ou remoção vinculada à OS",
        total: components.count,
        items: (components.data ?? []).map((component) => {
          const snapshot = relation(component.installation_snapshot);
          const catalog = relation(snapshot.catalog);
          const unit = relation(snapshot.unit);
          return {
            title: value(catalog.name),
            lines: [
              "P/N registrado na instalação: " + value(catalog.part_number),
              "S/N registrado na instalação: " + value(unit.serial_number),
              "Posição: " + value(component.position),
              ...(component.work_order_id === id
                ? [
                    "Instalação informada: " +
                      physicalDate(component.installed_at),
                  ]
                : []),
              ...(component.removal_work_order_id === id
                ? ["Remoção informada: " + physicalDate(component.removed_at)]
                : []),
              "Registro da instalação no sistema: " +
                time(component.created_at),
            ],
          };
        }),
      },
    ],
  };
}
