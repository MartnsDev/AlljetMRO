# Componentes Instalados — revisão funcional

Data: 06/12/2026. Branch: `feat/installed-components-20261204`.
Repositório: https://github.com/MartnsDev/AlljetMRO.

## Comportamento entregue

O componente é a unidade de `part_instances`, identificada pelo catálogo de P/N/fabricante e pelo número de série. Não foi criado um segundo saldo de estoque. O cadastro existente continua sendo usado para criar a unidade; sua ficha reúne os dados opcionais, documentos, fotografias, instalação e histórico.

| Requisito                     | Implementação                                                                                                                                                                                                                                                                                                               |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identificação e classificação | Catálogo existente e `component_profiles`: nome, descrição, código interno, modelo, categoria, ATA, sistema, subsistema e observações. P/N, fabricante e série seguem as proteções de identidade já revisadas.                                                                                                              |
| Controle técnico opcional     | Horas, ciclos, validade e vida útil exigem documento comprobatório previamente vinculado à unidade. Campos vazios permanecem sem informação; não viram zero automaticamente.                                                                                                                                                |
| Instalação                    | Aeronave, posição, data física informada, data automática do registro, responsável declarado e OS opcional da mesma aeronave. Unidades armazenadas precisam de condição e documentação conferidas para instalar.                                                                                                            |
| Consulta por aeronave         | Seção Componentes Instalados, cartões/tabela, busca por identificação, nome, matrícula, ATA e código; ordenação por sistema, categoria, ATA ou posição. Até 25 unidades por página, com total e navegação.                                                                                                                  |
| Fotografias                   | Câmera e galeria, fila de até 20 imagens, descrição e tipo individuais, responsável e horário do registro automáticos, ampliação, tela cheia quando suportada e foto principal por instalação.                                                                                                                              |
| Arquivos privados             | Bucket privado existente, JPEG/PNG até 4 MB, extensão/assinatura/hash/tamanho e decodificação conferidos no servidor. Imagens aguardam verificação de segurança; somente arquivos liberados podem ser exibidos ou baixados, com sessão válida e sem cache público.                                                          |
| Substituição                  | Remoção e instalação em uma transação, com versões das duas unidades, instalação anterior exata, destino ativo, condição do removido e OS válida. A nova unidade pode ser escolhida no estoque ou cadastrada em outra aba antes da confirmação. A ficha nova abre para completar o registro e fotografar a nova instalação. |
| Integridade de estoque        | Unidade instalada não aparece como disponível. A remoção mantém documentação pendente e registra a condição escolhida. O fluxo existente de envio/retorno externo continua usando a mesma unidade serializada.                                                                                                              |
| Histórico                     | Instalações anteriores, dados originais, remoções, substituições, fotos, correções de descrição e vínculos documentais. Fotos não são transferidas para outra instalação. A seleção de principal preserva a principal da instalação encerrada.                                                                              |
| Comparação                    | Histórico da posição apresenta unidades anteriores/atuais lado a lado, com suas próprias fotos e datas. Até 25 instalações e 200 fotos por página; cada ficha individual permite percorrer todas as fotos em páginas de 25.                                                                                                 |
| QR                            | A etiqueta existente continua apontando para `/records/part_instances/{id}`, que agora inclui fotografias e histórico.                                                                                                                                                                                                      |
| Auditoria e autorização       | Sessão/dispositivo, confirmação de PIN, responsável declarado, hash da operação, idempotência e controle de versão permanecem na fronteira de servidor existente. Novas tabelas têm RLS e nenhum acesso de `anon`/`authenticated`.                                                                                          |

## Migração e preservação

Migration aditiva: `supabase/migrations/20261204193245_installed_components.sql`.

As instalações já existentes recebem uma cópia dos dados cadastrais, sem inventar data física ou responsável pela instalação. Duplicidades e posições ausentes de registros legados são preservadas. Novas ocupações conflitantes são bloqueadas; cada unidade legada pode ser removida explicitamente com auditoria. Históricos anteriores ao módulo continuam nos registros/auditoria existentes, sem reconstrução fictícia de eventos físicos.

Há índices e bloqueios transacionais para unidade e posição. Instalações novas rejeitam posição vazia e caracteres de controle/formatação invisíveis. Snapshots, associação da foto à unidade/instalação e versão do arquivo não podem ser reescritos. Não há exclusão automática de evidências. Correções de legenda mantêm o valor anterior na auditoria.

A branch reúne as revisões anteriores de peças/documentos, ferramentas, estoque, inventário e atualização do Next.js. Antes de uma publicação, é necessário revisar todas as migrations pendentes no ambiente de destino, não apenas a migration deste módulo.

## Validação local

- Instalação limpa com Node 24 e `npm ci --engine-strict`.
- Testes unitários: 170 passaram, incluindo imagens corrompidas, limite de pixels, metadados opcionais, dados técnicos sem prova e compatibilidade de XLSX.
- SQL: migrations em banco temporário, permissões/RLS, confirmação, rollback, idempotência, preservação de dados legados, evidências imutáveis, sete disputas concorrentes e dump/restauração.
- Supabase CLI Security Advisors: sem problemas na pilha local de componentes.
- Rodada ampla: 400 cenários de API/interface, incluindo matriz visual em dois temas e 12 larguras. Nove expectativas antigas de navegação/botões foram ajustadas e passaram na revalidação.
- Revalidação final: 115 testes passaram, incluindo toda a suíte de API, 27 cenários do módulo nos três navegadores, os nove testes corrigidos e formulários de relatório. Somando as rodadas, 406 cenários únicos foram cobertos.
- Conferência adicional após o filtro final de estoque: seis cenários de substituição e temas passaram nos três navegadores.
- TypeScript, ESLint, Prettier, busca de padrões de credenciais e build de produção: passaram.
- Dependências: `npm audit` sem vulnerabilidades, com resultado salvo em `docs/security/component-dependency-audit-20261206.json`.
- O rastreamento do build inclui os arquivos de runtime do ExcelJS/unzipper nas rotas de importação.

Os testes usam a pilha Docker separada `alljet-components-20261204`, dados fictícios e credenciais efêmeras. Nenhuma migration, teste, consulta ou publicação deste trabalho foi executada em produção.

## Dependências

A revisão identificou seis alertas moderados herdados na cadeia do ExcelJS. Overrides limitados ao `glob` do `archiver-utils` e ao `unzipper` do ExcelJS mantêm o ExcelJS 4.4.0 e removem a cadeia antiga com `fstream`/`rimraf`. Foram testadas leitura de planilhas em buffer e streaming e a exclusão de arquivos em diretórios com chaves. O ExcelJS usa carregamento nativo no servidor do Next.js para preservar os adaptadores opcionais de ZIP como opcionais.

O advisory [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) registra a correção no glob 14.0.6. Não foi aplicado o downgrade do ExcelJS sugerido pelo `npm audit fix --force`. A instalação limpa do lockfile corrigido reportou zero vulnerabilidades.

## Limites operacionais e publicação

- Fotografias são evidências de um registro e não confirmam automaticamente condição técnica, instalação atual ou aeronavegabilidade. O sistema não substitui documentos técnicos obrigatórios, registros oficiais ou certificações.
- O responsável é autodeclarado conforme o modelo de acesso existente; não equivale a assinatura técnica.
- A imagem é preparada no navegador em JPEG, até 3.000 pixels no lado maior. O operador precisa conferir a legibilidade antes de registrar. Data automática significa data do registro, não data original EXIF da captura.
- Os testes de imagens liberadas simulam o parecer confiável do scanner somente no banco local. O worker/scanner real precisa estar operacional no destino; fotos pendentes permanecem bloqueadas.
- Testes de câmera incluem arquivos e fluxo sintético. Chromium em celular simulado não comprova funcionamento em todos os aparelhos físicos/iOS. Tela cheia depende do navegador; há ampliação em diálogo como alternativa.
- Uma resposta perdida após o envio não prova rollback. O arquivo privado possivelmente já vinculado pela transação é preservado e a repetição da mesma operação consulta o resultado já salvo. Não se apagam evidências por causa de timeout.
- Esta entrega é uma branch de revisão. Aplicar migrations no Supabase remoto, mesclar na principal ou publicar na Vercel exige a etapa de publicação autorizada.
