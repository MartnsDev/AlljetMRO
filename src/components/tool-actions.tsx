"use client";
import Link from "next/link";
import { OperationForm } from "./operation-form";
import type { Row } from "@/lib/server/queries";
import type { Field } from "@/lib/domain/resources";
import type { ToolCustody } from "@/lib/domain/tool-custody";
import { dateBR } from "@/lib/utils";
const field = (
  key: string,
  label: string,
  type: string,
  required = true,
): Field => ({ key, label, type, required });
export function ToolActions({
  row,
  custody,
}: {
  row: Row;
  custody: ToolCustody;
}) {
  const loan = custody.checkout;
  const toolLabel = `${String(row.name)} · ${String(row.code)}`;
  return (
    <section
      className="card stack tool-custody"
      aria-label="Guarda e movimentação da ferramenta"
    >
      <h2>Guarda e movimentação</h2>
      {loan ? (
        <>
          <dl className="detail-list">
            <div>
              <dt>Responsável pela retirada</dt>
              <dd>{loan.mechanic}</dd>
            </div>
            <div>
              <dt>Destino / finalidade</dt>
              <dd>{loan.destination}</dd>
            </div>
            <div>
              <dt>Retirada em</dt>
              <dd>{dateBR(loan.createdAt)}</dd>
            </div>
            <div>
              <dt>Retorno previsto</dt>
              <dd>{loan.dueAt ? dateBR(loan.dueAt) : "Não informado"}</dd>
            </div>
            {loan.aircraft && (
              <div>
                <dt>Aeronave</dt>
                <dd>{loan.aircraft}</dd>
              </div>
            )}
          </dl>
          <Link href={`/records/tool_checkouts/${loan.id}`}>
            Consultar esta retirada e seu histórico
          </Link>
          {custody.inKit && (
            <p className="notice">
              Cadastro associado a kit. Confira a composição e o fluxo de{" "}
              <Link href="/records/tool_kits">devolução do kit</Link> antes de
              registrar um retorno individual.
            </p>
          )}
          <OperationForm
            title="Devolver ferramenta"
            key={loan.id}
            description={`${toolLabel}. Devolvendo a retirada de ${loan.mechanic}, destinada a ${loan.destination}. O recebimento não libera a ferramenta para uso: sem avaria informada, ela fica em quarentena até conferência e liberação.`}
            hiddenSummaryKeys={["tool_id", "checkout_id"]}
            fields={[
              {
                ...field("location_id", "Local de guarda", "ref:locations"),
                activeOnly: true,
              },
              field(
                "condition",
                "Estado na devolução",
                "select:quarantine,damaged,missing",
              ),
            ]}
            command={{
              action: "tool_return",
              data: { tool_id: row.id, checkout_id: loan.id },
            }}
          />
        </>
      ) : (
        <>
          {custody.blockedReasons.length ? (
            <div className="notice" role="status">
              <strong>Retirada indisponível</strong>
              <ul>
                {custody.blockedReasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          ) : (
            <OperationForm
              title="Retirar ferramenta"
              description={`${toolLabel}. Confira o destino, o responsável e o retorno previsto antes de registrar.`}
              hiddenSummaryKeys={["tool_id"]}
              fields={[
                field("destination", "Destino / finalidade", "text"),
                field(
                  "aircraft_id",
                  "Aeronave (se aplicável)",
                  "ref:aircraft",
                  false,
                ),
                field("task_id", "Tarefa", "ref:maintenance_tasks", false),
                field(
                  "work_order_id",
                  "Ordem de serviço",
                  "ref:work_orders",
                  false,
                ),
                field("due_at", "Retorno previsto", "datetime-local", false),
              ]}
              command={{ action: "tool_checkout", data: { tool_id: row.id } }}
            />
          )}
          {!row.archived_at && row.status !== "in_use" && (
            <div className="form-actions">
              <OperationForm
                title="Registrar condição"
                variant="outline"
                description={`${toolLabel}. A liberação exige calibração válida, quando aplicável, e ausência de ocorrências pendentes.`}
                hiddenSummaryKeys={["tool_id"]}
                fields={[
                  field(
                    "status",
                    "Estado informado",
                    "select:available,damaged,maintenance,quarantine,missing,retired,calibration",
                  ),
                ]}
                command={{
                  action: "tool_condition",
                  data: { tool_id: row.id },
                }}
              />
              <OperationForm
                title="Registrar calibração"
                variant="outline"
                hiddenSummaryKeys={["tool_id"]}
                fields={[
                  field("performed_at", "Data da calibração", "date"),
                  field("due_at", "Próximo vencimento", "date"),
                  field(
                    "result",
                    "Resultado informado",
                    "select:accepted,rejected",
                  ),
                  field(
                    "certificate_reference",
                    "Referência do certificado",
                    "text",
                  ),
                ]}
                command={{ action: "calibration", data: { tool_id: row.id } }}
              />
            </div>
          )}
        </>
      )}
      <p className="fine-print">
        Toda movimentação exige confirmação do operador e preserva o histórico.
        Devolver à guarda não significa liberar para uso.
      </p>
    </section>
  );
}
