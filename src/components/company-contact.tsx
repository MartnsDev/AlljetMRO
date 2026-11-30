import Image from "next/image";
import { BrandLogo } from "./brand-logo";
import { company } from "@/lib/company";

export function CompanyContact() {
  return (
    <section
      className="card company-contact"
      aria-labelledby="company-contact-title"
    >
      <div className="company-contact-header">
        <div>
          <span className="eyebrow">{company.systemName}</span>
          <h2 id="company-contact-title">{company.name}</h2>
          <p>{company.description}</p>
        </div>
        <BrandLogo />
      </div>
      <div className="company-contact-grid">
        <section>
          <h3>Organização</h3>
          <p>
            Peças, ferramentas, materiais e aeronaves conectados à rotina de
            manutenção.
          </p>
        </section>
        <section>
          <h3>Rastreabilidade</h3>
          <p>
            Movimentações, documentos e responsáveis reunidos no histórico
            operacional.
          </p>
        </section>
        <section>
          <h3>Gestão integrada</h3>
          <p>
            Ordens de serviço, tarefas e alertas para acompanhar cada etapa do
            trabalho.
          </p>
        </section>
      </div>
      <figure className="institutional-photo">
        <Image
          src={company.imagery.maintenance}
          alt="Aeronave e equipamentos em ambiente de manutenção"
          width={1800}
          height={1200}
          sizes="(max-width: 760px) 100vw, 80vw"
        />
        <figcaption>
          {company.imagery.caption} Foto: {company.imagery.credit}.
        </figcaption>
      </figure>
    </section>
  );
}
