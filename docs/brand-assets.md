# Identidade visual — Alljet Manutenção

Nome institucional: **Alljet Manutenção**. Nome do sistema: **Alljet MRO**.
Descrição: **Sistema integrado de gestão de manutenção aeronáutica.** Idioma: português do Brasil.

`src/lib/company.ts` centraliza nome, descrição, logotipo, prefixo de downloads e referência fotográfica. `src/app/brand-theme.css` centraliza a paleta e os tokens dos temas claro e escuro. Os componentes existentes e as regras operacionais foram preservados.

## Logotipo e ícones

O arquivo `public/alljet-logo.png` já estava disponível no projeto. O arquivo original e sua proporção de 300 × 70 foram preservados. No tema claro, o texto preto aparece sobre fundo branco. No tema escuro, um filtro CSS inverte a luminosidade e recompõe a matiz para tornar o texto claro e manter a asa vermelha, com fundo transparente. A impressão remove o filtro. Não foi criado outro logotipo.

Os ícones PWA (`public/icon.svg`, `icon-192.png`, `icon-512.png`) e o favicon (`public/brand/favicon.png`) compõem esse mesmo arquivo, com fundo branco e identificação MRO. O vermelho e o preto da referência orientam a paleta; os tons de apoio são escolhas de interface, não um manual oficial da marca.

Montserrat Regular e Bold são fontes genéricas preservadas, hospedadas localmente. Licença: `public/brand/OFL-Montserrat.txt`.

## Fotografia ilustrativa

- Arquivo: `public/brand/aircraft-maintenance.jpg`.
- Autor: Peter Xie / Pexels.
- Página: https://www.pexels.com/photo/large-commercial-airplane-in-maintenance-hangar-37616785/
- Fonte: https://images.pexels.com/photos/37616785/pexels-photo-37616785.jpeg?auto=compress&cs=tinysrgb&w=1800
- Licença consultada em 30/11/2026: https://www.pexels.com/license/ permite uso gratuito em aplicações; não permite sugerir endosso por pessoas ou marcas retratadas.
- A imagem é servida localmente. As telas a identificam como ilustrativa; ela não representa instalações, clientes ou capacidade operacional da Alljet.

## Recursos antigos retirados

Foram retirados de `public/brand` os quatro logotipos `logo-blue`, `logo-primary`, `logo-official`, `logo-ochre`, o favicon dourado e as seis fotografias institucionais `hangar-contact`, `hangar-aircraft`, `hangar-interior`, `hangar-hd`, `hangar-sign`, `hangar-front`. O antigo `favicon.png` foi substituído pelo ícone Alljet. Nenhum desses arquivos mantinha referência ativa no código no momento da retirada.

Não foram alteradas fotografias, certificados, documentos ou registros operacionais do banco ou Storage.

## Contatos e compatibilidade

Endereço, telefone, WhatsApp, e-mail e políticas externas da antiga empresa foram retirados das interfaces. Não foram atribuídos contatos ou políticas fictícios à Alljet. Os dados oficiais podem ser acrescentados após fornecimento pelo responsável.

Permanecem os domínios Vercel, referências Supabase, nome de cookies `lavilli_*`, chave de preferência `lavilli-theme`, nomes de serviços, segredos de CI e identificadores de testes isolados. São contratos técnicos de compatibilidade, não marca exibida. Renomeá-los requer uma etapa própria com revisão de dependências.

Relatórios anteriores, evidências de publicação, migrations e registros históricos conservam a identidade de sua época. A troca visual local não altera a titularidade nem separa dados das empresas, e não comprova que uma nova versão foi publicada.
