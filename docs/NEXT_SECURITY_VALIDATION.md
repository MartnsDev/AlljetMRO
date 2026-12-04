# Atualização de segurança do Next.js e dependências

Revisão de **04/12/2026**, branch `fix/next-security-20261204`, somente no repositório `MartnsDev/AlljetMRO`. Base independente: `e0f0cb860ff08141fb11b79f6b708f1558e24b49`, correspondente à main usada nesta revisão. Não depende das migrações das branches de peças, ferramentas, estoque ou inventário.

## Resultado e alterações

O audit inicial do lockfile apontou **12 entradas de dependências vulneráveis**: uma crítica, uma alta e dez moderadas. O pacote Next.js aparecia associado a sete advisories; dependências transitivas também contribuíam para as contagens. Isso não equivale a doze falhas remotas comprovadamente exploráveis nesta aplicação.

O audit posterior retornou **zero alertas** nas dependências de aplicação e desenvolvimento, conforme o registro npm consultado nessa data. [Evidência sanitizada com versões, intervalos e advisories](security/dependency-audit-20261204.json).

| Componente              | Antes     | Nesta revisão                                    |
| ----------------------- | --------- | ------------------------------------------------ |
| Next.js                 | 16.4.3    | 16.5.0                                           |
| eslint-config-next      | 16.4.3    | 16.5.0                                           |
| ws                      | 8.22.0    | 8.23.1                                           |
| cross-spawn, transitivo | 7.0.6     | 7.1.2                                            |
| ESLint                  | 10.13.0   | 9.39.5, conforme compatibilidade do plugin React |
| Runtime declarado e CI  | Node 22.x | Node 24.x                                        |

- Next.js, seu pacote de lint e ws foram fixados em versões exatas; as transitivas vulneráveis foram atualizadas respeitando as faixas dos seus pacotes pais. O lockfile registra a árvore resultante. Não foi usado `npm audit fix --force`.
- O leitor existente `@zxing/library@0.23.0` declara Node >=24. O projeto, `.nvmrc`, as duas workflows e as instruções de publicação foram alinhados em Node 24. Os testes usam Node **24.23.0 / npm 11.21.3**, baixados da distribuição oficial e conferidos por SHA-256; o Node do sistema e os runtimes privados anteriores foram preservados.
- Instalação limpa por `npm ci --engine-strict`, sem `--legacy-peer-deps`. A CI passa a reprovar também advisories moderadas. O comando de instalação preparado para a próxima publicação Vercel usa a mesma validação.
- Nenhuma regra de lint, validação de tipos, autenticação, RLS, permissão de Storage ou mecanismo de auditoria foi desabilitado. Webpack e a configuração de checagem TypeScript já existente foram preservados.
- O teste antigo de OCR procurava a mensagem de upload dentro de `.scanner`, embora a operação estivesse na ficha da peça. O seletor foi corrigido para o status da tela efetiva, mantendo a verificação de envio, vínculo e identificação.
- Acrescentada regressão de login/logout que verifica HttpOnly, Secure e SameSite do cookie de sessão e ausência de `x-middleware-set-cookie` no retorno. Isso verifica as rotas Node.js desta aplicação, sem alegar reprodução do vetor específico de Edge descrito pelo fabricante.
- O executor local aceita `VERIFICATION_SUPABASE_WORKDIR` para ler o status de uma stack local separada. Continua rejeitando backend fora de loopback e não carrega credenciais de produção. A configuração Supabase versionada não foi alterada.

## Aplicabilidade dos avisos

A [publicação oficial de novembro](https://nextjs.org/blog/november-2026-security-release) detalha vazamentos/contaminação de cache, exposição de cookies em rotas Edge, encaminhamento de respostas comprimidas e rejeição de SVG na otimização de imagens. A gravidade atribuída pelo fabricante pode diferir da classificação apresentada pelo npm audit.

As buscas no código desta base não identificaram `use cache`, `unstable_cache`, habilitação de Cache Components ou rotas declaradas como Edge. `next.config.ts` mantém a configuração anterior; `src/proxy.ts` mantém CSP com nonce e cache privado. Os cookies de autenticação são definidos pelo código em `src/lib/server/auth.ts` e `src/app/api/auth/[action]/route.ts`. Imagens da marca usam `next/image`; documentos privados passam por validação e retorno construído no servidor em `src/app/api/documents/[id]/route.ts`. O e-mail em `src/lib/server/mail.ts` processa o JSON do provedor, sem repassar a resposta HTTP inteira ao navegador.

Essas observações delimitam o que foi encontrado no código; não são uma prova de inexistência de todas as combinações de exploração ou de segurança das configurações externas. O framework foi atualizado independentemente disso.

O advisory de cross-spawn trata de arquivos batch/argumentos no Windows; os testes locais e a CI usam Linux. O ws permanece como transporte do cliente Supabase no servidor e nos testes; sua atualização foi validada pelos fluxos locais, sem testes de negação de serviço em produção.

## Verificações

- Instalação limpa com engines e peers verificados: passou.
- `npm audit --json`: zero alertas no snapshot registrado, incluindo desenvolvimento.
- **129 testes unitários passaram**, em 17 arquivos.
- TypeScript, ESLint e formatação completa: passaram.
- Build de produção local com Next.js 16.5.0 e Node 24: passou, sem o aviso de vulnerabilidade que interrompia o build anterior.
- **279 execuções da matriz completa de navegadores/API passaram**, sendo 204 em navegador (68 por projeto: Firefox, Chromium computador e viewport móvel) e 75 de API/segurança.
- O teste adicional dos cabeçalhos/cookies de autenticação passou. Total: **280 execuções de integração/interface aprovadas**, somando a matriz completa e essa regressão.

A matriz usa Firefox e Chromium, computador e viewport móvel. Cobre formulários e navegação, login/logout, revogação, CSP e cache privado, rejeição de acessos anônimos, Data API, arquivos privados, importação/exportação, estoque, ferramentas, inventário, remessas, leitores de códigos, OCR e ciclo da câmera. Imagens e streams sintéticos não comprovam funcionamento de câmera física, foco real ou aparelhos Android/iOS. WebKit autenticado não foi executado sobre HTTP; cookies Secure não foram relaxados.

## Isolamento e reprodução

Foi criado um Supabase Docker **exclusivo desta revisão**, `alljet-next-security-20261204`, com API/DB em portas 55421/55422, a partir das nove migrações da main. Contém somente dados fictícios produzidos pelos testes. A stack temporária foi encerrada ao finalizar, e somente os volumes fictícios criados nesta revisão foram removidos. As stacks locais usadas pelas outras revisões foram preservadas. Nenhuma migração ou teste foi executado contra o backend de produção.

Para reproduzir, use Node 24 e `npm ci --engine-strict`. Prepare uma cópia ignorada de `supabase/config.toml` e `supabase/migrations` em `.local-secrets/security-stack/supabase`, com project_id exclusivo e portas locais livres. O executor permite usar essa pasta sem editar a configuração versionada:

```bash
npx --yes supabase@2.122.0 start --workdir .local-secrets/security-stack --exclude realtime,imgproxy,studio,edge-runtime,logflare,vector,supavisor,mailpit
VERIFICATION_SUPABASE_WORKDIR=.local-secrets/security-stack PLAYWRIGHT_CHANNEL=chromium npm run test:full -- --project=desktop --project=mobile --project=firefox --project=functional-api
```

Depois de obter o build válido, o teste adicional pode ser executado com `VERIFICATION_REUSE_BUILD=1` e `--project=functional-api --grep 'security update:'`, mantendo o workdir local. O executor recusa reutilizar o build se os arquivos de aplicação/configuração/lockfile tiverem sido modificados depois dele.

## Pendências e promoção

1. **Correção futura anunciada:** o Next.js publicou aviso de uma nova rodada de correções para **15/12/2026**, na linha 16.5.x. Os detalhes completos e versões afetadas ainda não estavam publicados na fonte consultada. Esta revisão não afirma corrigir antecipadamente essas falhas nem cria atualização agendada. Conferir o [aviso oficial](https://nextjs.org/blog/upcoming-nextjs-security-release-december-2026) e atualizar quando o patch estiver disponível.
2. **Lint descontinuado:** `eslint-plugin-react@7.37.5`, incluído na configuração oficial do Next.js, declara suporte à linha ESLint 9 (`^9.7`), sem declarar compatibilidade com ESLint 10. ESLint 10 causava conflito de peer. ESLint 9.39.5 permite instalação coerente e preserva as regras, mas está marcado como descontinuado pelo npm. Uma migração de lint para uma linha suportada, sem perder regras React, permanece necessária. Não foi ocultado esse aviso nem forçada uma faixa incompatível.
3. **Outros avisos de manutenção:** o npm também informa depreciações de glob/fstream na árvore existente e recomenda revisar scripts de instalação de esbuild/Tesseract. Zero advisories não equivale a suporte ativo ou ausência de riscos em todos os pacotes.
4. **Produção:** main, Vercel, Supabase remoto, variáveis e serviços operacionais não foram alterados. Antes de promover, revisar esta branch, aprovar publicação, conferir Node 24 no build/runtime e executar o smoke HTTPS autorizado. Não é necessário aplicar uma nova migração de banco para esta correção. Os arquivos de migração permanecem iguais aos da base.
5. **Rollback:** manter referência da versão aprovada, mas avaliar o retorno às vulnerabilidades corrigidas antes de reativar a implantação anterior. Não fazer rollback de credenciais nem usar versões com falhas conhecidas como solução permanente.

Fontes primárias: [release Next.js 16.5](https://nextjs.org/blog/next-16-5), [correções de novembro](https://nextjs.org/blog/november-2026-security-release), [versões Node suportadas na Vercel](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions), [releases Node.js](https://nodejs.org/en/about/previous-releases), metadados/advisories do registro npm registrados na evidência sanitizada e documentação distribuída com `next@16.5.0` em `node_modules/next/dist/docs/app/`.
