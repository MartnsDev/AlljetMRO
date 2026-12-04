# Leitor de etiquetas — Alljet MRO

Revisão iniciada em 30/11/2026 e retomada em 02/12/2026. Escopo: leitor, identificação dos registros, geração e impressão de etiquetas. Nenhuma migração ou alteração de registros operacionais em produção.

## Problemas e correções

- A leitura usava a busca geral, que admitia correspondências parciais. Agora `/api/scan` exige sessão, limita tentativas e consulta códigos exatos; ausência de registro, falha de banco e ambiguidade são resultados distintos. Zeros à esquerda são preservados. Caracteres curingas são escapados.
- O conteúdo lido podia levar diretamente à navegação. Agora somente URLs da origem atual em `/records/<entidade permitida>/<UUID>` são aceitas; outros conteúdos devem ser identificadores de até 100 caracteres. Scripts, URLs externas, parâmetros, controles e entradas acima de 500 caracteres são rejeitados. O operador confere o resultado e escolhe “Abrir ficha”.
- Acrescentados seleção de dispositivo, preferência por câmera traseira, foco contínuo e iluminação quando o dispositivo informa suporte. Há alternativas para falta de HTTPS/API, permissão negada, câmera ausente ou ocupada.
- Câmera e consulta são encerradas ao cancelar, trocar dispositivo, ocultar ou sair da página. Respostas antigas são descartadas. Há bloqueio de consultas simultâneas, repetição imediata e limitação da decodificação dos quadros.
- Fotografias são validadas e processadas localmente: até 20 MB e 48 megapixels. Não há envio nem armazenamento da imagem; somente o código vai à API. HEIC depende do decodificador nativo do navegador; a mensagem orienta usar JPEG/PNG quando incompatível.
- QR Code, Code 128, Code 39, EAN-13 e Data Matrix têm casos automatizados com imagens reais geradas. EAN-13 mantém seus 13 dígitos, inclusive zero inicial. EAN-8, UPC-E, Code 93, ITF, Aztec, PDF417 e Codabar estão configurados, mas não possuem a mesma validação de ponta a ponta nesta etapa. GS1 e terminadores personalizados de leitores físicos dependem de ensaio específico.
- Etiquetas passaram de QR de 200 px com margem mínima para 600 px, margem de quatro módulos e correção M. A impressão usa disposição própria para papel compacto ou paisagem, inclusive 30 × 30 mm.

## Associação e segurança

As etiquetas são geradas sob demanda por `src/app/api/labels/route.ts`. O QR contém a URL canônica com entidade e UUID; não contém credenciais ou estado mutável. Não existe tabela de imagens de etiquetas: a associação é o UUID existente no Supabase. As etiquetas anteriores dessa mesma origem continuam aceitas.

Entidades permitidas: ferramentas, kits, localizações, peças serializadas, lotes de estoque e catálogo de peças. A resposta mostra dados selecionados do registro e suas relações, como código, nome, série, P/N, situação e localização. Lotes incluem saldo físico, reservado e não reservado; isso não constitui autorização de saída. Registros arquivados são identificados como tal quando acessados pelo QR da ficha.

A API segue a sessão e o modelo existente de acesso compartilhado ao hangar. O cliente privilegiado fica em módulo `server-only`, acessado pela rota depois da autenticação. A revisão não cria isolamento por usuário nem altera RLS, buckets, permissões ou segredos. Fotos não são enviadas ao Supabase. Nenhuma leitura chama operações de movimentação. A ficha mantém as regras, confirmações e auditoria já existentes.

## Arquivos

- `src/components/qr-scanner.tsx`: interface, ciclo da câmera e consulta.
- `src/lib/barcode-reader.ts`: formatos e decodificação local de fotos.
- `src/lib/domain/scan.ts`: validação, tipos e lista de entidades.
- `src/lib/server/scan.ts`, `src/app/api/scan/route.ts`, `src/lib/server/errors.ts`: consulta autenticada e erros.
- `src/app/api/labels/route.ts`, `src/app/(hangar)/records/[entity]/[id]/page.tsx`: etiquetas e acesso à impressão.
- `src/app/globals.css`: interface responsiva do leitor.
- `tests/scan*.test.ts`, `tests/full/scanner.spec.ts`: testes novos; atualizados os testes existentes de câmera, dashboard, API e OCR para a seleção explícita de resultado.
- `scripts/test-full.mjs`, `scripts/test-https-server.mjs`, `tests/full/helpers.ts`: espera de inicialização com timeout e servidor HTTPS local opcional, usando certificado e chave fornecidos pelo operador; origem e URLs das etiquetas de teste acompanham o protocolo. Cookies Secure e a validação TLS são mantidos.
- `playwright.full.config.ts`: cobertura Chromium, Firefox e WebKit com emulação de iPhone. No Linux iniciado pelo VS Code Snap, somente variáveis de bibliotecas GTK/GIO do Snap são removidas do processo WebKit de teste, pois causavam erro interno antes de carregar qualquer página.
- Ajuste de logo em tema escuro solicitado anteriormente: tokens em `brand-theme.css`, exibição em `globals.css` e documentação de marca. O PNG original foi preservado.

## Validação e limites

Resultados em 02/12/2026, usando Node 22:

| Verificação                                              | Resultado                                                                                                                                       |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript e ESLint                                      | Aprovados                                                                                                                                       |
| Unitários                                                | 129 aprovados em 17 arquivos                                                                                                                    |
| Build de produção                                        | Aprovado, com os avisos de dependência abaixo                                                                                                   |
| Navegador e integração local                             | 103 cenários únicos verificados: 97 aprovados na rodada ampla; seis cenários de câmera repetidos e aprovados após corrigir seletores dos testes |
| API/acesso anônimo/CSRF/cabeçalhos                       | 13 aprovados                                                                                                                                    |
| HTTPS local com validação de certificado no cliente Node | Um teste adicional de integração de etiquetas aprovado; quatro entidades e escape de HTML                                                       |
| WebKit/iPhone simulado autenticado                       | Pendente: cookies Secure exigem HTTPS; o WebKit instalado não confiou na CA de teste local                                                      |
| Hardware físico                                          | Não executado                                                                                                                                   |

As correções dos seis testes foram localizar a seleção de câmera pelo papel acessível `combobox`, aguardar o estado visível da câmera e usar o nome real “Encerrar câmera” durante a permissão pendente. Os limites padrão das asserções foram preservados. Os testes de movimentação verificam confirmação, exclusão de ações incompatíveis e eventos de auditoria com ator e operação. Foram corrigidos também dados de teste incompatíveis com Code 39 (minúsculas) e identificadores de série compartilhados entre execuções. Isso não alterou dados reais nem regras do aplicativo.

Os logs locais ficam em `/tmp/alljet-unit-clean.log`, `/tmp/alljet-full-final.log`, `/tmp/alljet-camera-final.log`, `/tmp/alljet-api-final.log` e `/tmp/alljet-tls-final.log`. O resultado da implantação e a verificação pública HTTPS serão registrados na entrega.

O build informou sete avisos moderados da versão Next.js 16.4.3, confirmados no endpoint oficial de advisories do npm. A aplicação continua nessa versão; não foi feita atualização ampla de dependências nesta revisão do leitor. A atualização de segurança segue pendente. Exemplos: https://github.com/advisories/GHSA-mfr8-8qww-v76h e https://github.com/advisories/GHSA-f3mh-rxg3-f5g2. Não foi afirmada explorabilidade específica desses avisos no projeto.

Os testes de integração recusam credenciais fora de `localhost`/`127.0.0.1` e usam somente o Supabase Docker local, com PIN e sessão de teste. Simulações incluem câmera por `canvas.captureStream`, permissões, desconexão da rede, resposta 503 e teclado com Enter. Isso não substitui câmera, leitor USB/Bluetooth, impressora ou telefone físico.

Na retomada, a ponte Docker antiga perdia pacotes entre os containers. Reiniciar serviços não resolveu. Os sete containers `supabase_*_lavilli-jet` foram ligados à rede local temporária `alljet-scanner-validation-20261202`, preservando nomes, aliases, portas e volumes, e desconectados da ponte defeituosa. O plano com aliases anteriores está em `/tmp/alljet-scanner-network-plan.json`. Os aliases `db`, `rest`, `kong` e `api.supabase.internal` foram preservados na nova rede. Nenhum daemon, firewall ou banco de produção foi modificado. A primeira preparação WebKit coincidiu com a recuperação e recebeu HTTP 500. A repetição estabilizada abriu as páginas, mas a sessão não foi enviada pelo navegador sobre HTTP: o build de produção mantém cookies Secure. Esse resultado não conta como aprovação de iOS. Os ensaios com CA local não foram aceitos pelo WebKit instalado, e a alternativa em container encontrou dependências ausentes. Não foram desabilitados Secure, TLS, autenticação ou validações para aprovar a suíte.

Pendências físicas: Android e iPhone/Safari via HTTPS; permissão real; alternância de lentes; lanterna e autofocus reais; leitura em baixa luz, reflexos, etiquetas impressas/desgastadas e operação com luvas; leitores físicos e seus terminadores; qualidade de impressão térmica em 30 × 30 mm. A validação pública HTTPS deve ser distinguida da validação autenticada e de hardware. Não foram inventados resultados desses ensaios.

## Comandos de reprodução

Para reproduzir após a revisão de segurança de 04/12/2026, use Node 24 e o Supabase local ativo. Os resultados originais acima foram obtidos com Node 22. O executor obtém somente as credenciais locais e gera um PIN de teste aleatório.

```sh
npm run typecheck
npm run lint
npm test -- --maxWorkers=1
PLAYWRIGHT_CHANNEL=chromium npm run test:full -- --project=desktop --project=mobile --project=firefox --project=functional-api --grep 'scanner:|QR photo|photographed Code|synthetic camera|permission denial|pending permission|known finder|global search and QR|labels encode|stock receipt|tools enforce|operation confirmation'
```

Para WebKit, use um certificado de localhost confiável no navegador do computador. O executor não instala CAs no sistema nem ignora erros TLS. Em HTTP, o executor não inclui WebKit na matriz padrão e rejeita sua seleção explícita com uma mensagem de configuração. Isso não é aprovação de iOS: a matriz HTTPS precisa ser executada separadamente.

```sh
VERIFICATION_TLS_CERT=/caminho/privado/localhost-cert.pem \
VERIFICATION_TLS_KEY=/caminho/privado/localhost-key.pem \
PLAYWRIGHT_CHANNEL=chromium npm run test:full -- --project=scanner-webkit
```

`VERIFICATION_REUSE_BUILD=1` pode ser usado apenas depois do build atual. O executor compara as datas dos fontes/configuração/lockfile e recusa reutilizar um build desatualizado.
