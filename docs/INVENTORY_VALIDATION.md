# Inventário físico e conciliação de divergências

Revisão de 04/12/2026, branch `fix/inventory-reconciliation-20261204`, somente no repositório `MartnsDev/AlljetMRO`. Esta revisão **depende da revisão de estoque**, base commit `d4f51d9` da branch `fix/stock-integrity-20261204`. Não altera as branches de peças ou ferramentas. Publicação em produção continua pendente de aprovação.

## Problemas encontrados e correções

- **Contagem antiga aceita depois de movimentações.** Antes, a conciliação comparava somente o saldo atual com o saldo esperado. Uma saída e uma entrada podiam devolver a mesma quantidade, tornando uma contagem antiga aparentemente válida. Cada nova contagem agora guarda a versão do lote observada pelo operador; o servidor confere essa versão tanto ao registrar quanto ao conciliar. Uma alteração de reserva também invalida a referência anterior, mesmo sem mudar o saldo físico.
- **Valores conciliados diferentes dos revisados.** A conciliação agora exige a versão da própria contagem. Se outro operador fizer uma recontagem, a confirmação antiga é recusada. A versão fica vinculada ao comando confirmado por PIN e hash; os valores são relidos da contagem no banco.
- **Ausência de recontagem segura.** A nova operação de recontagem exige versão atual do item e do lote, usa uma quantidade explicitamente informada e atualiza a referência de saldo. A auditoria mantém os valores anteriores; não se exclui nem substitui a ficha por outra. Itens já conciliados não são reabertos.
- **Inventário encerrado ainda com ações de alteração.** Contagem, recontagem, conciliação e encerramento bloqueiam primeiro a mesma sessão de inventário no banco. Não se registra nova contagem nem se concilia uma sessão encerrada. O encerramento normal exige contagens e nenhuma pendência ativa. Uma sessão vazia oferece uma ação explícita de encerramento sem contagens nem ajuste de saldo; se outra pessoa acrescentar uma contagem após essa tela, a confirmação vazia é recusada. Repetir uma operação já concluída continua devolvendo o resultado idempotente, sem refazer o ajuste.
- **Sobra liberada automaticamente.** Uma conciliação que aumenta o saldo deixa condição e documentação pendentes, como um recebimento. Ajustes negativos preservam a condição do material restante e não podem reduzir o físico abaixo das reservas. Uma contagem sem diferença registra a conferência sem reescrever a versão do lote.
- **Contagens sem contexto de local ou de versão.** O registro exige que o lote pertença ao local da sessão e que o local esteja ativo. Criar inventários em local inativo/arquivado também é bloqueado no banco. O local não pode ser inativado/arquivado enquanto houver sessão aberta; após o encerramento, seguem as verificações de ocupação anteriores. Valores negativos, NaN, infinitos ou maiores que o limite existente de 1.000.000.000.000 são recusados. Zero e frações continuam válidos.
- **Interface genérica e encerramento ambíguo.** A ficha apresenta os lotes daquele local, identificação do material, saldo atual, valores contados, pendências e ações da contagem exata. O campo de contagem começa vazio, inclusive para evitar assumir zero. Depois do cadastro, abre-se a sessão efetivamente criada. Lotes e contagens têm paginação separada, com 25 registros por página.
- **Esquema ainda não atualizado.** A interface e as rotas de confirmação/operação recusam os novos comandos quando a coluna de referência da migração não existe. Falha de comunicação não é tratada como ausência de migração. A migração aplica coluna, trigger e guardas da função na mesma transação, evitando uma atualização parcial no fluxo previsto.

## Escopo operacional

A sessão representa os **lotes escolhidos e registrados naquele local**. Seu encerramento não certifica que todos os lotes do local foram contados. O sistema não congela todas as movimentações do local durante o inventário: uma movimentação invalida a contagem correspondente e exige nova conferência física. A sessão encerrada e a auditoria permanecem consultáveis.

A nova coluna `physical_count_items.lot_version` permanece nula para registros anteriores. Não se inventa uma versão histórica a partir do saldo atual. Contagens antigas pendentes exigem recontagem física explícita antes de conciliar; contagens antigas já conciliadas permanecem históricas.

## Arquivos principais

- `supabase/migrations/20261204183201_inventory_reconciliation_guards.sql`: coluna de referência, proteção de local e de sessão aberta, e atualização dos trechos de contagem/recontagem/conciliação/encerramento da função existente. Mantém assinatura, autenticação, auditoria, confirmação, hash, idempotência, RLS e permissões. Interrompe a transação se não reconhecer a estrutura da função.
- `src/lib/domain/inventory.ts`, `commands.ts`: estados e validação dos comandos.
- `src/lib/server/inventory.ts`, `inventory-availability.ts`, `errors.ts`: consultas autenticadas, paginação, disponibilidade da migração e mensagens.
- `src/app/api/confirm/route.ts`, `src/app/api/operations/route.ts`: verificação da migração depois da autenticação, antes de confirmar ou executar comandos de inventário.
- `src/components/inventory-panel.tsx`, `inventory-actions.tsx`, `record-actions.tsx`, `record-create.tsx`, `src/app/(hangar)/records/[entity]/[id]/page.tsx`, `resources.ts`: interface contextual e navegação.
- `supabase/tests/inventory.sql`, `scripts/test-db.sh`: regras e duas novas corridas independentes.
- `tests/inventory.test.ts`, `inventory-availability.test.ts`, `document-page.test.ts`, `tests/full/inventory.spec.ts`, `functional.spec.ts`, `helpers.ts`, `playwright.full.config.ts`: regressões e matriz.

## Validação local

- **141 testes unitários passaram**, em 20 arquivos. Incluem versões obrigatórias, zero/frações, quantidades inválidas, paginação, registro antigo sem versão, reserva, sessão encerrada e recusa dos comandos no esquema antigo.
- Banco temporário criado a partir das migrações da branch: regras de negócio, rollback, permissões das 42 tabelas públicas, tratamento de registros antigos, sobra pendente e auditoria passaram. **Cinco corridas concorrentes** e dump/restauração passaram: retirada de ferramenta, saída de estoque, repetição idempotente, encerramento versus nova contagem, recontagem versus conciliação.
- Advisor de segurança: `supabase db advisors --local --type security --level warn --fail-on error` não apontou problemas. Executado exclusivamente no Docker local; não é validação das configurações de produção.
- TypeScript, ESLint, verificação de padrões reconhecidos de segredos e build de produção local passaram.
- A matriz final teve **33 execuções aprovadas**, sendo 30 em navegadores (Firefox e Chromium, computador e viewport móvel) e três de API. Inclui encerramento explícito de sessão vazia e proteção do local durante uma sessão aberta. Após o último ajuste de apresentação da confirmação, o build foi repetido e os três retestes desse fluxo passaram. Cenários incluem cadastro real, campo vazio, conciliação, encerramento, recontagem auditada, saldo que volta ao mesmo valor, sobra, reserva, item revisto por outro operador, local diferente, sessão encerrada, corrida ao encerrar, resposta perdida e paginação além do primeiro lote exibido. Inclui regressões de estoque e remessas.

Comandos: `npm run test -- --maxWorkers=1`, `npm run test:db:docker`, `npm run typecheck`, `npm run lint`, `npm run check:secrets`; `PLAYWRIGHT_CHANNEL=chromium npm run test:full -- --project=desktop --project=mobile --project=firefox --project=functional-api --grep 'inventory:|inventory count|stock receipt|external shipment'`.

## Limitações e promoção

Nenhum registro real foi modificado ou excluído. Não houve migração, teste ou consulta interna no Supabase de produção nesta revisão. As verificações usam Supabase Docker, dados fictícios, Firefox e Chromium com viewport de computador e móvel; não comprovam operação em aparelhos físicos Android/iOS. Os navegadores não tiveram cookie Secure ou validações desativados.

A versão Next.js 16.4.3 continua sinalizando vulnerabilidade conhecida. A atualização de segurança permanece pendente e separada desta revisão; o build foi repetido após o lembrete automático, mantendo o aviso.

A verificação de padrões de segredos não substitui auditoria completa do histórico Git. Não foram corrigidas divergências reais existentes nem apagadas reservas para permitir um ajuste. Inventário integral do local, bloqueio operacional completo e cancelamento de contagens pendentes não foram introduzidos. Sessões vazias podem ser encerradas explicitamente, com confirmação e auditoria. Registros arquivados ou inconsistências anteriores que impeçam a recontagem exigem tratamento específico com auditoria.

Antes de promover: revisar a alteração sobre a branch de estoque, aprovar explicitamente o acesso ao ambiente, preparar backup e rollback da função anterior, aplicar a migração atomicamente e publicar a aplicação compatível. A interface nova falha de forma explícita se a migração ainda não estiver disponível; a interface antiga não conhece a exigência de versão. Reverter apenas a interface não desfaz a nova exigência nem deve remover o histórico das recontagens. Main, Supabase e Vercel de produção permanecem inalterados.

Referência para os bloqueios: [PostgreSQL 17 — Explicit Locking](https://www.postgresql.org/docs/17/explicit-locking.html).
