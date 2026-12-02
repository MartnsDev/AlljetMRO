# Reformulação para Alljet MRO — 30/11/2026

Implementação local da identidade Alljet Manutenção sobre a arquitetura existente. Nenhuma publicação, alteração remota, migração ou mudança de autenticação faz parte desta entrega.

## Escopo

- Identidade reutilizável em `src/lib/company.ts` e tema em `src/app/brand-theme.css`.
- Logotipo fornecido em login, configuração, navegação e ajuda; favicon e ícones de instalação derivados do mesmo arquivo.
- Login, painel, rodapé, ajuda institucional, relatórios PDF, etiquetas HTML, nomes de downloads e assunto de notificações atualizados.
- Metadados, descrição, manifesto PWA e nome do pacote atualizados.
- Fotos e contatos da antiga empresa retirados das telas; fotografia ilustrativa licenciada hospedada localmente.
- Documentação de uso e identidade atualizada; evidências históricas preservadas.
- Expectativas dos testes ajustadas à marca e ao nome dos arquivos exportados.

## Preservação

As rotas e regras operacionais, autenticação por PIN compartilhado, cookies, sessões, contratos de API, segurança de uploads, migrations, Supabase e regras de acesso foram preservados. Os riscos descritos na auditoria anterior não foram corrigidos por esta reformulação visual.

Identificadores com o nome anterior ainda existem onde necessários à compatibilidade ou à evidência histórica. Domínios, credenciais, projetos externos e dados não foram renomeados nem transferidos. Esta entrega não transforma registros históricos de uma empresa em registros de outra.

## Recursos e pendências institucionais

Veja [origens, licença, recursos retirados e compatibilidade](brand-assets.md). O arquivo original do logotipo foi preservado. O ajuste posterior para o tema escuro usa filtro CSS de exibição, documentado em `brand-assets.md`. Contatos oficiais e um manual formal de marca da Alljet ainda não foram fornecidos; não foram inventados.

## Validação

Verificações locais realizadas:

- TypeScript, ESLint, Prettier e verificação de padrões de segredos: aprovados.
- Vitest: 97 testes aprovados em 14 arquivos. A primeira execução encontrou bloqueio de `spawnSync tar` pelo sandbox; a repetição com permissão de execução passou sem mudança no código de backup.
- Build Next.js de produção: aprovada após repetição solicitada pelo próprio framework em razão do alerta de segurança descrito abaixo. O rastreamento da rota `/api/reports` inclui o logotipo para o PDF também no pacote de implantação.
- Playwright de acesso/API e marca: 16 testes aprovados, incluindo desktop e celular, logotipo e fotografia carregados, ícones/manifesto PWA, persistência do tema, acesso anônimo negado e CSRF.
- Capturas do login claro em desktop, login escuro em celular e painel foram inspecionadas visualmente. Os testes de interface usam Chromium; as entradas de câmera são sintéticas, sem homologação de hardware físico.
- Matriz visual: 46 rotas × 12 larguras × 2 temas = 1.104 combinações aprovadas, incluindo teclado, modal e zoom de 200%. Sem erros de página/console/HTTP ou transbordamento horizontal; cancelamentos esperados de prefetch não são tratados como falhas.
- Suíte completa local: **164 testes aprovados** nos projetos `functional-api`, `desktop`, `mobile` e `visual` (8,3 minutos). Abrange login dos dois mecânicos, segurança, CRUD, estoque, concorrência, inventário, ferramentas, kits, remessas, importação, câmera sintética/OCR local, arquivos privados, etiquetas e relatórios.
- Após o ajuste final de CSS da legenda móvel: build padrão `.next` aprovada; **3 testes visuais aprovados novamente**, incluindo a matriz completa de 1.104 combinações. Os **16 testes de acesso/API e marca também passaram novamente** sobre essa build final.

Comandos executados: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run format:check`, `npm run check:secrets`; `npm run test:full -- --project=functional-api --project=desktop --project=mobile --project=visual` com Chromium e backend local; e Playwright dos projetos `api`, `chromium` e `mobile` com `TEST_BASE_URL=http://localhost:3100`. A repetição final usou apenas o projeto `visual`, a build já produzida e as mesmas verificações de acesso/marca.

O navegador conectado não estava disponível; a validação visual utilizou as capturas da suíte Playwright existente. O Supabase local de testes inicialmente respondia 503 porque o container de banco estava sem conexão à rede Docker. Foi reconectado à rede local já existente, e os serviços de teste foram reiniciados. Não houve reset de banco, alteração de schema ou execução de migrations do projeto. Nenhum teste usou produção.

A busca final em `src` encontrou o nome antigo somente no domínio de teste autorizado, no nome dos cookies e na chave de preferência de tema. Não restaram referências institucionais antigas nas interfaces.

Comparação SHA-256 confirmou preservação de `.env.local`, configuração/migrations/testes SQL do Supabase, autenticação, cliente de banco e regras de ambiente. A CLI atualizou apenas seu cache ignorado `supabase/.temp/cli-latest`.

## Pendência de segurança da dependência

A versão instalada do Next.js é 16.4.3. A consulta `npm audit --omit=dev` apontou uma dependência com severidade moderada (`next`, sete avisos associados; nenhuma ocorrência alta ou crítica nessa consulta). O build emitiu alerta e permitiu continuar após repetição. Isso não comprova exploração no aplicativo.

Avisos reportados pelo registro oficial do npm: [GHSA-mfr8-8qww-v76h](https://github.com/advisories/GHSA-mfr8-8qww-v76h), [GHSA-vc7v-qv4w-wrv8](https://github.com/advisories/GHSA-vc7v-qv4w-wrv8), [GHSA-7qx7-33qx-rqx2](https://github.com/advisories/GHSA-7qx7-33qx-rqx2), [GHSA-f3mh-rxg3-f5g2](https://github.com/advisories/GHSA-f3mh-rxg3-f5g2), [GHSA-pc58-hwjq-p385](https://github.com/advisories/GHSA-pc58-hwjq-p385), [GHSA-rhh4-g77r-r9qj](https://github.com/advisories/GHSA-rhh4-g77r-r9qj), [GHSA-vvgp-ww4w-46vf](https://github.com/advisories/GHSA-vvgp-ww4w-46vf).

Recomenda-se atualizar o Next.js para uma versão corrigida e repetir as verificações antes de publicar. Nenhuma versão de dependência foi alterada nesta reformulação; em `package.json` e no lockfile mudou apenas o nome do pacote. O host de testes usa Node 20.20.2; o projeto declara Node 22.x, que continua sendo o alvo para validação da CI/publicação.

## Arquivos alterados

- `DESIGN_SYSTEM.md`
- `README.md`
- `docs/DEMO_LAVILLI_JET.md`
- `docs/KNOWN_LIMITATIONS.md`
- `docs/brand-assets.md`
- `docs/manual-usuario.md`
- `next.config.ts`
- `next-env.d.ts` (referência de tipos regenerada pela build padrão)
- `package-lock.json`
- `package.json`
- `public/brand/favicon.png`
- `public/icon-192.png`
- `public/icon-512.png`
- `public/icon.svg`
- `scripts/verify-demo.mjs`
- `scripts/verify-deployment.mjs`
- `src/app/(hangar)/dashboard/page.tsx`
- `src/app/api/documents/[id]/route.ts`
- `src/app/api/jobs/route.ts`
- `src/app/api/labels/route.ts`
- `src/app/api/reports/route.ts`
- `src/app/globals.css`
- `src/app/layout.tsx`
- `src/app/login/page.tsx`
- `src/app/manifest.ts`
- `src/components/brand-logo.tsx`
- `src/components/company-contact.tsx`
- `src/components/login-form.tsx`
- `src/components/shell.tsx`
- `src/lib/company.ts`
- `tests/e2e/browser.spec.ts`
- `tests/full/dashboard.spec.ts`

## Arquivos adicionados

- `docs/ALLJET_REBRAND.md`
- `public/brand/aircraft-maintenance.jpg`
- `src/app/brand-theme.css`

Os onze arquivos institucionais retirados e o favicon substituído estão discriminados em `brand-assets.md`. O logotipo `public/alljet-logo.png` já existia e foi preservado.
