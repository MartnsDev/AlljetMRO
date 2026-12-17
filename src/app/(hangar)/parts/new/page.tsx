import Link from "next/link";
import { PartEditor } from "@/components/part-editor";
import { partTrackingReady } from "@/lib/server/part-tracking";
export default async function NewPart() {
  return (
    <section className="card stack">
      <h1>Cadastrar peça individual</h1>
      <p>
        Cadastre a identificação, o local completo e fotos da peça e da
        localização.
      </p>
      {(await partTrackingReady()) ? (
        <PartEditor />
      ) : (
        <p className="notice">
          Este ambiente aguarda as migrations de localização e histórico.
        </p>
      )}
      <Link href="/search">Pesquisar peça existente</Link>
    </section>
  );
}
