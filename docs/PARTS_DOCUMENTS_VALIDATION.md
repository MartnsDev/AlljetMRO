# Peças: cadastro, P/N, série e documentos

Revisão iniciada em 02/12/2026 e retomada em 04/12/2026. Branch independente `fix/parts-records-20261202`, baseada em `e0f0cb8`, exclusivamente no repositório MartnsDev/AlljetMRO. Não incorpora a revisão de ferramentas nem altera a versão publicada.

## Problemas e alterações

- A preparação do cadastro cortava P/N e série em 100 caracteres. Agora aceita até 200 sem cortar, rejeita controles/caracteres invisíveis e parâmetros repetidos, preservando zeros, pontuação e distinção entre `0` e `O`. A sessão é conferida antes de consultar identificação.
- Fabricantes diferentes podem ter o mesmo P/N e série. A busca exata retorna fichas reais e exige escolha explícita diante de ambiguidade. Listas de catálogo e referências mostram P/N, descrição e fabricante; a ficha mostra o fabricante efetivo. São exibidas até seis correspondências.
- Comparações normalizadas no banco bloqueiam novos P/N duplicados por fabricante e séries duplicadas por identificação, inclusive quando o fabricante é nulo ou existem catálogos antigos equivalentes. Locks de transação evitam duplicidade concorrente. Registros arquivados também reservam a identidade. Nenhum registro anterior foi mesclado, reescrito ou removido.
- Alterar o P/N/fabricante do catálogo podia reclassificar silenciosamente todas as unidades existentes. O banco agora impede mudança da identidade; edição descritiva continua disponível. Série e catálogo da unidade também permanecem protegidos.
- Após criar uma unidade, a tela abre sua ficha real. Ao criar primeiro o catálogo, usa o P/N efetivamente salvo e mantém a série revisada.
- O envio de documento podia apagar o objeto já confirmado no banco quando a resposta RPC se perdia. Agora conserva os bytes diante de resultado incerto e permite confirmar novamente a mesma operação sem outro upload. Uma resposta válida de operação concorrente permite remover somente a cópia não usada. Um objeto privado sem vínculo pode permanecer após falha anterior ao commit: exige reconciliação antes de remoção, sem presumir rollback a partir de timeout.
- A seleção de arquivo é reiniciada quando muda o documento. O uso explícito da foto da leitura a vincula à unidade e impede reutilização automática em outra unidade de mesmo P/N e série. O nome sugerido de documento longo usa uma descrição genérica; não corta identificadores.
- Vínculos de documentos repetidos são bloqueados, inclusive em concorrência. O destino não pode ser reatribuído. A interface permite arquivar um vínculo incorreto, preservando documento, versões e auditoria, e cadastrar o vínculo correto. Referências arquivadas são recusadas em novos vínculos e versões.
- Upload ou OCR não libera condição técnica nem documentação da peça. Arquivos seguem privados e pendentes de verificação de segurança, sem download enquanto pendentes.

## Arquivos principais

- `src/lib/domain/part-identity.ts`, `src/lib/domain/resources.ts`: validação de entrada.
- `src/lib/server/part-identity.ts`, `src/lib/server/queries.ts`: consulta autenticada e rótulos.
- `src/app/(hangar)/records/[entity]/page.tsx`, `[id]/page.tsx`, `src/components/part-identity-results.tsx`: identificação e fichas.
- `src/components/record-create.tsx`, `record-actions.tsx`: criação, edição e arquivamento.
- `src/components/part-document-capture.tsx`, `document-upload.tsx`, `photo-draft.tsx`: captura e associação explícita.
- `src/app/api/documents/upload/route.ts`, `src/lib/server/errors.ts`: integridade diante de falhas e mensagens.
- `supabase/migrations/20261203005241_part_identity_guards.sql`: funções e triggers, sem dependência da migração de ferramentas. Funções de consulta restritas ao backend, guards invoker com search_path vazio; RLS e grants anteriores preservados.
- `supabase/tests/part_identity.sql`, `scripts/test-db.sh`, `tests/part-identity.test.ts`, `tests/document-upload-integrity.test.ts`, `tests/full/parts.spec.ts`, `tests/full/camera.spec.ts`, `playwright.full.config.ts`: regressões.

## Validação local

- 135 testes unitários passaram, incluindo perda de resposta após commit, resposta malformada, retry da mesma operação e limpeza antes de iniciar a mutação.
- Banco temporário criado a partir das migrações desta branch: passou em regras de negócio, integridade, permissões das 42 tabelas públicas, rollback, três corridas existentes e dump/restauração. Nenhuma migração aplicada em produção.
- TypeScript e ESLint passaram. Build de produção local concluído. Busca por padrões de credenciais reconhecidos no código passou; isso não equivale a auditoria completa de segredos históricos.
- Matriz: 29 execuções aplicáveis, sendo 27 no navegador (Firefox, Chromium computador e viewport móvel) e duas de API. Na primeira execução, 26 passaram e três falharam porque o seletor de alerta também encontrava o anunciador do Next.js. Corrigido o seletor, os três passaram no reteste. O reteste final também cobre P/N e série de 200 caracteres sem truncamento ou rolagem horizontal na identificação. Nenhuma validação da aplicação foi removida.
- Comandos: `npm run test -- --maxWorkers=1`, `npm run test:db:docker`, `npm run lint`, `npm run typecheck`, `npm run check:secrets`; `PLAYWRIGHT_CHANNEL=chromium npm run test:full -- --project=desktop --project=mobile --project=firefox --project=functional-api --grep 'parts:|serialized part transfers|private document upload|real local OCR|a new PN|camera photo is normalized'`. Reteste direcionado: mesmos projetos de navegador, `--grep 'parts: exact punctuation'`. O runner faz build de produção local antes dos testes.

## Limites e publicação

A matriz usa Supabase local, dados fictícios, Firefox e Chromium (computador e viewport móvel). OCR processa uma imagem sintética real no navegador; o teste de câmera usa imagem preparada. Isso não comprova comportamento de câmera física, iluminação de hangar ou Android/iOS reais. iOS autenticado depende de HTTPS local confiável ou ambiente de homologação aprovado; cookies Secure não foram desabilitados.

O build local do Next.js 16.4.3 sinalizou vulnerabilidade conhecida na versão instalada; a atualização de segurança continua pendente e não foi incluída nesta revisão de peças. O build terminou após repetir o comando interrompido pelo lembrete, mantendo o aviso visível.

O antivírus não foi certificado por estes testes. O teste confirma bloqueio de download pendente e preservação da documentação como pendente. Não recupera arquivos eventualmente perdidos antes desta alteração. Duplicidades anteriores requerem levantamento e resolução individual, sem apagar histórico. Mudanças de identificação legítimas exigem um procedimento de correção auditada a definir; nesta versão, cadastra-se outra identificação.

Antes da promoção: revisar a migração, preparar backup e rollback, aprovar explicitamente o acesso/migração em produção e validar o fluxo autenticado no ambiente aprovado. A inspeção anterior do Supabase de produção foi recusada pela revisão automática por faltar autorização para esse ambiente; ela não foi repetida nesta etapa. Git main, Vercel e Supabase de produção permanecem inalterados.
