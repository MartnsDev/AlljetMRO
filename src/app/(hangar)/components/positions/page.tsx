import Link from "next/link";
import { z } from "zod";
import { notFound } from "next/navigation";
import { positionHistory } from "@/lib/server/components";
import { Episode } from "@/components/component-panel";
import { ComponentGallery } from "@/components/component-gallery";
export default async function Position({
  searchParams,
}: {
  searchParams: Promise<{
    aircraft?: string;
    position?: string;
    page?: string;
  }>;
}) {
  const q = await searchParams;
  if (
    !z.uuid().safeParse(q.aircraft).success ||
    typeof q.position !== "string" ||
    q.position.length > 200
  )
    notFound();
  const aircraft = q.aircraft!;
  const position = q.position;
  const page = Math.max(1, Number.parseInt(q.page || "1", 10) || 1);
  const { episodes, photos } = await positionHistory(aircraft, position, page);
  const href = (n: number) =>
    `?${new URLSearchParams({ aircraft, position, page: String(n) })}`;
  return (
    <div className="stack">
      <Link href={`/records/aircraft/${aircraft}#componentes`}>
        Voltar à aeronave
      </Link>
      <h1>Histórico da posição {position || "legada não informada"}</h1>
      <p>
        Compare os registros anteriores e atuais lado a lado. Cada fotografia
        mantém sua própria data de registro; não comprova instalação atual.
      </p>
      <div className="component-comparison">
        {episodes.map((e) => (
          <section className="card" key={e.id}>
            <Episode episode={e} />
            <ComponentGallery
              photos={photos.filter((p) => p.installation_id === e.id)}
              mainPhoto={e.main_photo_id}
            />
          </section>
        ))}
      </div>
      {!episodes.length && <p>Sem registros nesta posição.</p>}
      <p className="fine-print">
        Até 25 instalações e as 200 fotos mais recentes dessas instalações nesta
        página. Consulte cada ficha para percorrer todas as fotos.
      </p>
      <nav className="pagination">
        {page > 1 && <Link href={href(page - 1)}>Anterior</Link>}
        {episodes.length === 25 && (
          <Link href={href(page + 1)}>Mais instalações</Link>
        )}
      </nav>
    </div>
  );
}
