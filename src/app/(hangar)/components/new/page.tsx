import { partTrackingReady } from "@/lib/server/part-tracking";
import { PartEditor } from "@/components/part-editor";
import { z } from "zod";
import Link from "next/link";
import { session } from "@/lib/server/auth";
import { resources } from "@/lib/domain/resources";
import { RecordCreate } from "@/components/record-create";
export default async function NewComponent({
  searchParams,
}: {
  searchParams: Promise<{ aircraft?: string }>;
}) {
  await session();
  const candidate = (await searchParams).aircraft;
  const aircraft = z.uuid().safeParse(candidate).success
    ? candidate
    : undefined;
  return (
    <section className="card stack">
      <h1>Cadastrar componente</h1>
      <p>
        Use o catálogo de P/N e fabricante existente e informe o número de série
        individual. Depois complete os dados do componente, documentos e
        fotografias na ficha criada.
      </p>
      <Link href="/components?state=all">
        Selecionar componente já cadastrado no estoque
      </Link>
      <Link href="/records/part_catalog">
        Consultar ou cadastrar P/N e fabricante
      </Link>
      {await partTrackingReady() ? <PartEditor aircraft={aircraft}/> : <RecordCreate
        entity="part_instances"
        title="Componente individual"
        aircraftId={aircraft}
        initial={{}}
        fields={resources.part_instances.fields}
      />}
      <p>
        A instalação exige condição e documentação conferidas. Na ficha, use
        Registrar instalação para informar aeronave, posição, data e OS.
      </p>
    </section>
  );
}
