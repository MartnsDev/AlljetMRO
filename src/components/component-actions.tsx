"use client";
import Link from "next/link";
import { ComponentReplacement } from "./component-replacement";
import type { Row } from "@/lib/server/queries";
import {
  componentFields,
  type ComponentProfile,
  type Installation,
} from "@/lib/domain/components";
import type { Field } from "@/lib/domain/resources";
import { dayKeySP } from "@/lib/utils";
import { OperationForm } from "./operation-form";
const field = (
  key: string,
  label: string,
  type: string,
  required = true,
): Field => ({
  key,
  label,
  type,
  required,
  activeOnly: type.startsWith("ref:"),
});
export function ComponentActions({
  unit,
  profile,
  current,
  suggestedAircraft,
}: {
  unit: Row;
  profile: ComponentProfile;
  current: Installation | null;
  suggestedAircraft?: string;
}) {
  const base = { part_id: unit.id, version: unit.version };
  const removal = [
    field("removed_at", "Data da remoção", "date"),
    field("destination_id", "Destino do componente removido", "ref:locations"),
    field(
      "condition",
      "Condição do removido",
      "select:pending,unserviceable,quarantine,scrap",
    ),
    field(
      "work_order_id",
      "Ordem de serviço da aeronave",
      "ref:work_orders",
      false,
    ),
  ];
  return (
    <div className="stack">
      <div className="record-actions">
        <OperationForm
          title="Editar dados do componente"
          variant="outline"
          fields={componentFields}
          initial={profile}
          command={{ action: "component_profile", data: base }}
          buildData={(data) => ({ profile: data })}
          reviewData={(data) => data.profile as Record<string, unknown>}
        />
        {!current && unit.logistics === "stored" && (
          <OperationForm
            title="Registrar instalação"
            hiddenSummaryKeys={["part_id", "version"]}
            fields={[
              field("aircraft_id", "Aeronave", "ref:aircraft"),
              field("position", "Posição de instalação", "text"),
              field("installed_at", "Data da instalação", "date"),
              field(
                "work_order_id",
                "Ordem de serviço da aeronave",
                "ref:work_orders",
                false,
              ),
            ]}
            initial={{
              installed_at: dayKeySP(),
              aircraft_id: suggestedAircraft,
            }}
            command={{ action: "component_install", data: base }}
            description="A unidade deve estar armazenada, com condição e documentação conferidas. A fotografia não comprova aceitação técnica."
          />
        )}
        {current && (
          <>
            <ComponentReplacement
              unit={unit}
              current={current}
              removalFields={removal}
            />
            <OperationForm
              title="Registrar remoção"
              hiddenSummaryKeys={["part_id", "version", "installation_id"]}
              variant="outline"
              fields={removal}
              initial={{ removed_at: dayKeySP() }}
              command={{
                action: "component_remove",
                data: { ...base, installation_id: current.id },
              }}
            />
          </>
        )}
      </div>
      <p className="fine-print">
        Para uma nova unidade,{" "}
        <Link href="/records/part_instances">cadastre a peça serializada</Link>,
        confira condição e documentação e retorne à substituição. Use a ficha
        individual para consultar a versão atual. Nunca use quantidade de lote
        para substituir um número de série.
      </p>
    </div>
  );
}
