# Ferramentas — retirada e devolução

Revisão de 02/12/2026. Código preparado e validado no ambiente local. A função de produção não foi inspecionada nem alterada: a consulta de definições e privilégios foi rejeitada pela revisão automática de aprovação por exceder o escopo local autorizado. A promoção para produção depende de aprovação explícita.

## Problemas encontrados

1. A devolução anterior recebia apenas `tool_id`: em `202610240008_operation_result.sql:95`, a função buscava a retirada aberta no momento da execução. Uma confirmação criada em uma tela antiga podia encerrar uma retirada posterior. Agora `checkout_id` é obrigatório no comando, integra o hash da confirmação e é conferido junto de `tool_id` e `returned_at is null` sob bloqueio transacional.
2. A versão 008 podia devolver diretamente ao estado disponível. A 009 alterava essa semântica por substituição textual. A nova migração uniformiza o recebimento sem avaria em quarentena, sem criar uma ocorrência de avaria fictícia. A liberação permanece uma operação explícita, com motivo e confirmação.
3. A condição de liberação anterior verificava o vencimento, mas não o resultado da última calibração registrada (`202610240008_operation_result.sql:108`). Agora a retirada e a liberação de ferramentas que exigem calibração também requerem o último resultado informado aceito e dentro do prazo. Não se trata de verificação externa de certificado ou assinatura técnica.
4. Local inativo podia ser escolhido como destino de guarda; chaves estrangeiras verificam existência, mas não atividade. A lista da devolução filtra locais ativos e o banco confere atividade e arquivamento novamente, com bloqueio compartilhado durante a operação. A retirada também confere o local de origem e referências não arquivadas.
5. Retorno previsto no passado era aceito. O banco agora rejeita esse prazo no momento da retirada, preservando a conversão existente para America/Sao_Paulo.
6. A interface escolhia ações apenas pelo estado cadastral, sem mostrar a retirada atual. Agora apresenta responsável original, destino, data, prazo e aeronave, quando informada, além do acesso ao histórico daquela retirada. Bloqueios de ocorrência, calibração, kit e local são apresentados antes da tentativa; a autorização final continua no banco.
7. A confirmação dependia apenas do estado React para impedir envio simultâneo. Foi acrescentado um bloqueio síncrono de requisições, limite de espera e mensagem compreensível quando a resposta não chega. A tentativa seguinte preserva o identificador da operação. O teste provoca perda da resposta depois da gravação e verifica que o empréstimo não é duplicado.

## Preservado

- Sessão, confirmação por PIN, responsável informado e hash de todo o comando.
- Idempotência e resultado persistido antes das verificações de uma nova movimentação: repetir uma operação já concluída não altera outra retirada.
- Índice de uma única retirada aberta por ferramenta, bloqueios de linhas e auditoria com responsável e operação.
- RLS, permissões, assinaturas das funções e estruturas das tabelas existentes.
- Cadastro e movimentações anteriores. Nenhuma migração antiga foi editada.
- Fluxo de kits: permanece no módulo existente. A associação atual de uma ferramenta a kit não é usada para inventar a origem de um empréstimo. A conferência e devolução completas existentes são exercitadas como regressão; revisão de devoluções parciais de kits não foi incluída nesta etapa.

## Arquivos

- `supabase/migrations/20261203000214_tool_custody_guards.sql`: atualização exclusiva dos trechos de retirada, devolução e condição na função existente. Usa a função legada quando presente; caso contrário, a função anterior direta. Interrompe sem aplicar a alteração se não reconhecer os marcadores esperados. A data do nome foi gerada pela CLI em UTC.
- `src/lib/domain/commands.ts`: vínculo obrigatório com a retirada exata.
- `src/lib/domain/tool-custody.ts`, `src/lib/server/tool-custody.ts`: consulta autenticada da guarda e dos bloqueios, sem associações aproximadas.
- `src/components/tool-actions.tsx`, `src/components/record-actions.tsx`, `src/app/(hangar)/records/[entity]/[id]/page.tsx`: ações e resumo da retirada atual.
- `src/components/operation-form.tsx`: envio único, espera limitada, repetição da mesma operação e ocultação dos identificadores internos no resumo destas ações.
- `src/lib/domain/resources.ts`, `src/lib/server/queries.ts`, `src/app/api/options/[entity]/route.ts`: filtro opcional de locais ativos, mantendo as listas anteriores por padrão.
- `src/lib/server/errors.ts`, `src/app/globals.css`: mensagens de conflito e apresentação da guarda.
- `tests/tool-custody.test.ts`, `tests/full/tools.spec.ts`, `tests/full/helpers.ts`, `playwright.full.config.ts`: testes e integração com os cenários existentes.

## Verificação

- Node 22: 131 testes unitários aprovados em 18 arquivos.
- Suíte de banco em banco temporário local: migrações, regras de negócio, permissões, rollback, três disputas concorrentes e dump/restauração aprovados.
- Transformação da função no formato 008 também verificada dentro de uma transação local revertida; essa checagem não certifica o estado atual da produção.
- ESLint e formatação: aprovados. TypeScript aprovado no build.
- Build de produção: aprovado após repetir o comando indicado pelo aviso do framework, mantendo o aviso visível.
- Navegador/integração: 30 cenários únicos aprovados em desktop Chromium, Android simulado e Firefox. Na rodada ampla, 29 passaram e o fluxo básico Firefox recebeu `ECONNRESET` numa chamada do cliente de teste. A repetição isolada desse mesmo cenário passou sem mudar o teste, adicionar retries automáticos ou ampliar timeouts. Essa oscilação de transporte foi registrada, não tratada como aprovação na primeira execução.
- Permissões locais verificadas após a migração: `run_operation` permanece executável apenas pelo backend entre os papéis de API; a função legada permanece sem execução para `anon`, `authenticated` e `service_role`. Ambas preservam `search_path` vazio e o comportamento `SECURITY DEFINER` que já possuíam.
- Logs locais: `/tmp/alljet-tools-unit.log`, `/tmp/alljet-tools-db.log`, `/tmp/alljet-tools-full.log`, `/tmp/alljet-tools-retest.log`, `/tmp/alljet-tools-lint.log`.

As primeiras tentativas dos novos testes usavam seleção exata por rótulo que incluía o asterisco visual de obrigatoriedade. Foram corrigidas para os papéis acessíveis dos campos, mantendo as validações de negócio. Os testes finais verificam gravações, estados e auditoria; não apenas a presença de botões.

Comando de navegador/integração, exclusivamente com o Supabase local:

```sh
PLAYWRIGHT_CHANNEL=chromium npm run test:full -- --project=desktop --project=mobile --project=firefox --project=functional-api --grep 'tools:|tools enforce|kit checklist|operation confirmation|opening the verified tool|stock receipt updates'
```

Os novos cenários incluem retirada/devolução pela interface, confirmação antes de gravar, guarda em quarentena e liberação separada, tela antiga após nova retirada, duas retiradas e duas devoluções concorrentes, replay, local inativo, prazo vencido, associação a kit, calibração reprovada e perda de resposta com envio repetido. Os cenários usam somente registros fictícios no Supabase Docker local. A regressão inclui o leitor de etiquetas e a interface de estoque.

## Pendências e entrada em produção

A versão instalada de Next.js mantém o aviso de segurança já documentado na revisão do leitor. Não foi realizada atualização geral de dependências nesta etapa.

Os testes de navegador cobrem Chromium desktop, emulação Android e Firefox. Não houve ensaio em aparelhos físicos ou homologação autenticada de iOS/WebKit. Não foram criados ou movimentados registros reais.

Após aprovação explícita:

1. Inspecionar somente as definições e os privilégios das funções `run_operation` e `run_operation_legacy` no projeto Supabase correto e guardar a definição anterior para rollback.
2. Comparar com os formatos testados e revisar os marcadores da nova migração. Não executar todo o histórico de migrações nem presumir que a versão 009 está instalada.
3. Preparar o build e coordenar a aplicação somente desta migração com a promoção da interface, para que os operadores recebam o vínculo obrigatório com a retirada. Telas anteriores precisam ser atualizadas.
4. Verificar a definição e as permissões resultantes sem criar movimentações reais de teste. Promover somente o repositório `MartnsDev/AlljetMRO` e o projeto Vercel já existente.

A alteração muda uma função usada em operações reais. Por isso, o estado exato da produção, o backup da definição e a coordenação do deploy precisam ser conferidos antes da aplicação. Nenhuma dessas etapas foi contornada após a rejeição automática.
