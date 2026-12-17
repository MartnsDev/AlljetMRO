# Cadastro, localização e histórico de peças

O cadastro completo está em /parts/new, também acessível pelo cadastro de componentes e pela busca global. Cada unidade utiliza o identificador de part_instances; catálogo, documentos, instalações, ordens de serviço e QR Code existentes continuam disponíveis.

## Localização e fotografias

Cadastre a árvore de localizações em Localizações: hangar, baia, armário ou carrinho e gaveta. O formulário pesquisa o caminho completo e permite uma descrição personalizada adicional. Uma peça instalada utiliza a aeronave, posição e o local da aeronave. Peças em remessa externa precisam retornar pelo fluxo de remessas antes da movimentação interna.

O formulário aceita câmera ou galeria, com prévia e até quatro fotos por atualização. Cada foto é comprimida no navegador para JPEG de até 1 MiB; confira a legibilidade. Uma mudança de local exige foto da peça e foto do destino. As cotas existentes por dispositivo continuam válidas (50 arquivos e 100 MiB por dia).

O bucket operational-documents permanece privado. Cada arquivo tem um caminho exclusivo, sem sobrescrita. O scanner existente precisa liberar os arquivos. A API assina os objetos por 60 segundos dentro do servidor e entrega os bytes somente após validar a sessão, o tamanho e o hash; a URL com token não é exposta ao navegador.

A busca mostra a foto mais recente da peça e a foto correspondente à visita atual no local. Uma foto da visita anterior não é reutilizada como evidência atual, mesmo quando a peça retorna à mesma gaveta. Fotos antigas sem localização comprovada permanecem na galeria, sem associação retroativa inventada.

## Histórico transacional

Os gatilhos capturam unidades, perfis, fotos, vínculos documentais, catálogo e mudanças relevantes de aeronave/localização. O responsável pelo histórico vem da sessão autenticada. Uma operação pode produzir vários snapshots internos; a aba Histórico completo agrupa-os pela operação, comparando o primeiro estado anterior ao último estado atualizado. Cada snapshot permanece armazenado.

Os registros anteriores à implantação recebem um estado inicial identificado como baseline. Os eventos anteriores já existentes na auditoria permanecem disponíveis. A implantação não reconstrói um histórico que não existia.

A tabela part_revisions tem RLS, não permite escrita pelo service_role e rejeita alteração, exclusão e truncamento pelos gatilhos. A única gravação acontece na mesma transação da alteração operacional, por função interna sem permissão de execução direta. Formulários desatualizados são recusados pelo controle de versão.

## Implantação

Aplicar, após as migrations existentes, nesta ordem:

1. 20261217010000_part_location_history.sql
2. 20261217010100_part_location_operations.sql
3. 20261217010200_part_location_queries.sql

O único projeto de produção autorizado é ecyzjuhryfqqpqoskyth. É necessário acesso da conta proprietária para conferir o schema implantado, realizar backup e aplicar as migrations. Sem a terceira migration, o novo formulário informa que o ambiente aguarda ativação e os fluxos existentes continuam disponíveis.

Manter o scanner de documentos ativo com sua configuração privada existente. Não tornar o bucket público nem colocar chaves service_role no cliente. Publicar a aplicação compatível após validar o banco.

## Validação isolada

Os testes SQL cobrem 100 edições consecutivas, paginação após 100 alterações, localização hierárquica, retornos ao mesmo lugar, fotos preservadas, rejeição de versões antigas, rollback de lotes inválidos e proteção do histórico. Os testes de API verificam o lote completo, arquivos inválidos, falha de armazenamento e repetição após perda da resposta. Os testes funcionais exercitam o cadastro com câmera/galeria, compressão, busca, movimentação, histórico e fotos privadas em desktop, celular e Firefox.

Este controle interno não substitui documentação oficial de manutenção aeronáutica, assinatura técnica ou autorização de retorno ao serviço.
