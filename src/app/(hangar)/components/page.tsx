import { ComponentList } from "@/components/component-list";
import type { ComponentQuery } from "@/lib/server/components";
export default async function Components({
  searchParams,
}: {
  searchParams: Promise<ComponentQuery>;
}) {
  return (
    <>
      <div className="page-heading">
        <span className="eyebrow">ALLJET MRO</span>
        <h1>Componentes Instalados</h1>
        <p>
          Peças serializadas, posições e evidências preservadas por instalação.
        </p>
      </div>
      <ComponentList query={await searchParams} />
    </>
  );
}
