"use client";
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import type { Field } from "@/lib/domain/resources";
import { OperationForm } from "./operation-form";
export function RecordCreate({
  entity,
  title,
  fields,
  initial,
  serialNumber = "",
  partNumber = "",
  aircraftId,
}: {
  entity: string;
  title: string;
  fields: Field[];
  initial: Record<string, unknown>;
  serialNumber?: string;
  partNumber?: string;
  aircraftId?: string;
}) {
  const router = useRouter();
  const openInventory = entity === "physical_counts";
  const continueToUnit = entity === "part_catalog" && Boolean(serialNumber);
  return (
    <OperationForm
      title={"Cadastrar · " + title}
      fields={fields}
      initial={initial}
      command={{ action: "create", entity }}
      refreshOnSuccess={
        !continueToUnit && !openInventory && entity !== "part_instances"
      }
      onSuccess={(saved) => {
        if (!continueToUnit && !openInventory && entity !== "part_instances")
          return;
        const id =
          saved && typeof saved === "object" && "id" in saved
            ? saved.id
            : undefined;
        if (typeof id === "string" && /^[a-f0-9-]{36}$/i.test(id)) {
          if (openInventory || entity === "part_instances") {
            router.push(
              `/records/${openInventory ? "physical_counts" : "part_instances"}/${id}${aircraftId && entity === "part_instances" ? `?install_aircraft=${aircraftId}#componente` : ""}`,
            );
            return;
          }
          router.push(
            "/records/part_instances?" +
              new URLSearchParams({
                catalog_id: id,
                serial_number: serialNumber,
                part_number:
                  saved && typeof saved === "object" && "part_number" in saved
                    ? String(saved.part_number)
                    : partNumber,
              }),
          );
        } else router.refresh();
      }}
    >
      <Plus size={18} /> Novo cadastro
    </OperationForm>
  );
}
