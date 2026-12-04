# Estoque e lotes: entrada, reserva, saída e transferência

Revisão de 04/12/2026, branch `fix/stock-integrity-20261204`, exclusivamente no repositório `MartnsDev/AlljetMRO`. Base: `e0f0cb8` (main publicado). As revisões de peças e ferramentas permanecem em suas branches; esta migração não depende delas.

## Problemas e correções

1. **Mistura de procedência no destino.** A transferência anterior comparava condição, documentação, proprietário e validade, mas permitia unir material de fornecedores, datas de abertura ou custos diferentes. Agora exige igualdade de todos esses campos e destino não arquivado. Uma divergência recusa toda a transação, sem alterar quantidades, versões ou auditoria dos lotes. Não renomeia nem une lotes automaticamente para contornar conflitos.
2. **Conferência de tela antiga.** Uma entrada posterior poderia ficar liberada por uma conferência iniciada antes desse recebimento. A operação `verify` agora exige a versão revisada do lote, incluída na confirmação e conferida sob bloqueio no banco. Entrada continua colocando condição e documentação como pendentes.
3. **Reservas sem contexto na interface.** O formulário anterior listava reservas de outros lotes e exigia digitar a quantidade exata manualmente. A ficha agora mostra somente reservas ativas daquele lote; cada botão vincula a reserva e sua quantidade integral. O banco confere lote, estado, arquivamento e quantidade, inclusive quando duas pessoas tentam concluir a mesma reserva. Liberação continua possível para material com condição/documentação pendentes; consumo da reserva continua bloqueado nesses casos.
4. **Campos incompatíveis com a operação.** API e banco exigem destino para transferência e reserva para liberação/consumo reservado; rejeitam esses vínculos em operações que não os usam. A validação SQL também rejeita zero, negativos, NaN, infinitos e valores acima do limite já adotado pela API: 1.000.000.000.000 por operação. Quantidades fracionárias continuam permitidas. Não foi imposto limite arbitrário novo ao saldo acumulado.
5. **Referências indisponíveis.** Um lote vazio podia permanecer em local posteriormente inativado/arquivado e receber material. O banco agora confere e bloqueia alterações concorrentes nas referências necessárias. Catálogo, local e vínculos de serviço arquivados são recusados nas operações correspondentes. Descarte não exige catálogo ativo; liberação de reserva não exige local/catalogação ativa. Não altera registros anteriores automaticamente.
6. **Concorrência em transferências opostas.** Transferências do mesmo catálogo/código obtêm um bloqueio de transação antes de bloquear os dois lotes, com ordem estável entre os registros existentes. Operações do restante do sistema preservam seus bloqueios e tratamento de conflito. Não é promessa de ausência de deadlocks entre todos os módulos; os cenários testados são descritos abaixo.
7. **Histórico de entrada ausente no destino.** Além da saída `transfer`, a transferência agora grava `transfer_in` no lote efetivamente recebido. Ambos usam o mesmo identificador de operação e responsável de auditoria. O campo `destination_id` conserva o significado de local de destino nos dois eventos. O resultado persistido inclui `destination_lot_id` e a interface oferece acesso à ficha real. Nenhuma movimentação antiga foi reconstruída ou inventada.
8. **Disponibilidade e ações da ficha.** Entradas, reservas, consumo livre, descarte e transferência têm formulários próprios. A ficha explica bloqueios e mostra físico, reservado e disponível para uso. A lista também considera catálogo/local ativos, condição, documentação e validade em America/Sao_Paulo. A autorização final permanece no servidor; esconder ações não é a proteção.
9. **Confirmação e falha de comunicação.** O formulário reutiliza o bloqueio síncrono de envio e os timeouts revisados na branch de ferramentas, sem dependência do módulo de ferramentas. Uma resposta perdida não prova rollback; a mensagem orienta a conferir histórico ou repetir a confirmação. A tentativa mantém o identificador da operação. UUIDs e versão internos ficam fora do resumo de estoque, e referências selecionadas aparecem pelo nome. Destinos da transferência são filtrados por locais ativos, mantendo o comportamento padrão das demais listas de opções.

## Arquivos principais

- `supabase/migrations/20261204181100_stock_integrity_guards.sql`: modifica somente o trecho `stock` da função existente, preservando assinatura, sessão, PIN, hash, idempotência, auditoria, RLS e permissões. Reconhece a função direta ou o par wrapper/legacy; falha sem alteração quando não encontra os marcadores esperados. Não cria tabelas nem altera migrações antigas.
- `src/lib/domain/commands.ts`, `stock.ts`: validação e apresentação da disponibilidade.
- `src/lib/server/stock.ts`, `queries.ts`, `errors.ts`: contexto autenticado, referências consultadas em lote, disponibilidade e mensagens.
- `src/components/stock-actions.tsx`, `record-actions.tsx`, `operation-form.tsx`: operações específicas, reservas e confirmação.
- `src/app/(hangar)/records/[entity]/page.tsx`, `[id]/page.tsx`: lista e ficha.
- `src/app/api/options/[entity]/route.ts`, `src/lib/domain/resources.ts`: filtro opcional de locais ativos e rótulo do recebimento por transferência.
- `supabase/tests/stock_integrity.sql`, `domain.sql`, `scripts/test-db.sh`: regressões SQL.
- `tests/stock.test.ts`, `tests/full/stock.spec.ts`, `dashboard.spec.ts`, `helpers.ts`, `playwright.full.config.ts`: testes e matriz de navegadores.

## Evidências locais

- 133 testes unitários passaram (18 arquivos).
- Banco temporário criado com as migrações desta branch: regras de negócio, quantidades inválidas, fornecedores/datas/custos incompatíveis, rollback, histórico no destino e conferência desatualizada passaram. Regressões de permissões das 42 tabelas públicas, três corridas existentes e dump/restauração também passaram.
- `supabase db advisors --local --type security --level warn --fail-on error`: nenhum problema apontado. A execução usa o Supabase Docker local compartilhado com as outras revisões, enquanto o teste SQL acima usa banco temporário com apenas as migrações desta branch.
- TypeScript, ESLint, build local de produção e verificação de padrões reconhecidos de segredos: concluídos. A verificação de padrões não equivale a auditoria completa do histórico Git.
- Matriz final: **36 execuções passaram**, sendo 33 em navegadores (Firefox, Chromium computador e viewport móvel) e três de API. A primeira execução encontrou três testes antigos procurando o botão removido “Movimentar estoque”; foram atualizados para os formulários específicos, sem remover as verificações de recebimento, conferência ou consumo. A matriz completa foi repetida com as alterações finais e passou integralmente.

Comandos: `npm run test -- --maxWorkers=1`, `npm run test:db:docker`, `npm run lint`, `npm run typecheck`, `npm run check:secrets`; `PLAYWRIGHT_CHANNEL=chromium npm run test:full -- --project=desktop --project=mobile --project=firefox --project=functional-api --grep 'stock:|stock receipt|inventory count|external shipment'`.

A matriz cobre quantidades inválidas, mistura de fornecedores, transferências opostas, reservas concorrentes, conclusão concorrente de uma reserva, interface de entrada até consumo/transferência com frações, reservas de outro lote, conferência antiga, resposta perdida depois do commit, estoque vencido, catálogo arquivado e local arquivado. Inclui regressões de inventário e remessas; isso não constitui revisão completa desses módulos.

## Limitações e promoção

Todos os registros usados são fictícios no Supabase local. Nenhuma migração, leitura de definições internas ou teste foi feito no Supabase de produção nesta etapa. Os navegadores são Firefox e Chromium, com viewport móvel; não são testes em aparelhos Android/iOS físicos. Não foi desabilitado cookie Secure, autenticação ou validação para aprovar os testes.

A versão instalada do Next.js continua em 16.4.3 e seu build sinalizou vulnerabilidade conhecida, pendência já registrada nas revisões anteriores. A atualização de segurança permanece separada; o build foi repetido após o lembrete automático, sem ocultar o aviso.

O consumo/liberação de reservas permanece integral, conforme a regra anterior. Reservas antigas inconsistentes exigem levantamento e conciliação específica. Não foram corrigidos saldos históricos, procedência anterior ou movimentos de entrada antigos ausentes. O limite da listagem na ficha é de 200 reservas ativas, com aviso explícito; concluir e atualizar permite carregar as seguintes.

Antes de promover: revisar a migração e a função real com aprovação explícita de acesso ao ambiente; preparar backup da definição anterior para rollback; coordenar a publicação da aplicação com a migração, pois a conferência passa a exigir versão; validar o fluxo autenticado no ambiente aprovado. Não basta reverter a interface para remover a exigência de versão. A revisão automática anterior recusou inspeção de produção por faltar autorização para esse ambiente; não houve tentativa de contornar essa decisão. Main, Supabase e Vercel de produção permanecem inalterados.

Referência técnica para a ordem dos bloqueios: [PostgreSQL 17 — Explicit Locking](https://www.postgresql.org/docs/17/explicit-locking.html).
