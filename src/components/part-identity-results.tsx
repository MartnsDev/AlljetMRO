import Link from "next/link";
import type { PartIdentity } from "@/lib/domain/part-identity";
export function PartIdentityResults({
  result,
  pn,
  sn,
  catalogId,
}: {
  result: PartIdentity;
  pn: string;
  sn: string;
  catalogId: string;
}) {
  return (
    <section
      className="card stack"
      aria-label="Identificação da peça"
      style={{ overflowWrap: "anywhere" }}
    >
      <p>
        P/N <strong>{pn || "não informado"}</strong> · S/N{" "}
        <strong>{sn || "não informado"}</strong>. Confira a identificação
        original; a leitura não altera nenhum cadastro.
      </p>
      {result.units.length > 0 && (
        <>
          <h2>
            {result.units.length > 1
              ? "Identificação ambígua: confira as fichas"
              : "Unidade já cadastrada"}
          </h2>
          <p>
            Abra a unidade existente para conferir os dados e seus documentos
            antes de cadastrar novamente.
          </p>
          <ul>
            {result.units.map((unit) => (
              <li key={unit.id}>
                <Link href={`/records/part_instances/${unit.id}`}>
                  P/N {unit.part_number} · S/N {unit.serial_number} ·{" "}
                  {unit.manufacturer || "Fabricante não informado"}
                  {unit.archived_at ? " · Arquivada" : ""}
                </Link>
              </li>
            ))}
          </ul>
          {result.units.length === 6 && (
            <p>
              Exibindo até seis correspondências. Confira o catálogo e o
              fabricante para restringir a identificação.
            </p>
          )}
        </>
      )}
      {!result.catalogs.length && (
        <p>
          Nenhum item do catálogo corresponde exatamente a esta identificação.{" "}
          <Link
            href={
              "/records/part_catalog?" +
              new URLSearchParams({ part_number: pn, serial_number: sn })
            }
          >
            Cadastrar o Part Number
          </Link>
          .
        </p>
      )}
      {result.catalogs.length > 1 && !catalogId && (
        <p>
          Este P/N possui mais de um cadastro ou fabricante. Escolha
          explicitamente o item correto.
        </p>
      )}
      {result.catalogs.length > 0 && (
        <p>
          Não é o fabricante correto?{" "}
          <Link
            href={
              "/records/part_catalog?" +
              new URLSearchParams({ part_number: pn, serial_number: sn })
            }
          >
            Cadastrar outro item do catálogo
          </Link>
          .
        </p>
      )}
      <ul>
        {result.catalogs.map((catalog) => (
          <li key={catalog.id}>
            {catalog.part_number} · {catalog.name} ·{" "}
            {catalog.manufacturer || "Fabricante não informado"}
            {catalog.archived_at ? " · Arquivado" : ""}
            {!catalog.archived_at && (
              <>
                {" · "}
                <Link
                  href={
                    "/records/part_instances?" +
                    new URLSearchParams({
                      part_number: catalog.part_number,
                      serial_number: sn,
                      catalog_id: catalog.id,
                    })
                  }
                >
                  Usar este item do catálogo
                </Link>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
