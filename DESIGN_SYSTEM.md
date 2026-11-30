# Sistema visual Alljet MRO

Fontes de verdade: `src/lib/company.ts` para a identidade pública, `src/app/brand-theme.css` para os tokens de cores, `src/app/globals.css` para os componentes e a geometria responsiva, e `src/components/ui/` para os controles reutilizáveis.

O logotipo fornecido usa vermelho e preto. A aplicação adota vermelho, grafite e neutros de apoio; isso não constitui um manual oficial de marca. Montserrat permanece local, com licença OFL. O logotipo original, sem recoloração ou deformação, tem fundo branco para contraste nos dois temas.

| Token          | Claro                    | Escuro                   |
| -------------- | ------------------------ | ------------------------ |
| Fundo          | #f4f5f7                  | #11151b                  |
| Superfície     | #ffffff                  | #1c222b                  |
| Texto          | #202630                  | #eef0f4                  |
| Secundário     | #5d6877                  | #b0bac8                  |
| Ação principal | #a6150e com texto branco | #a6150e com texto branco |
| Link/foco      | #a6150e                  | #ffaaa2                  |
| Sidebar        | #171b22                  | #13171d                  |

Espaçamento base: 4/8/12/16/24/32px. A estrutura operacional existente é preservada: sidebar desktop de 252px, drawer no celular, tabelas com rolagem local e modais acessíveis. Não esconder colunas essenciais por CSS.

Estados de negócio devem ter texto além da cor: disponível, em uso, quarentena, pendente, crítico e concluído administrativamente. Registro administrativo não equivale a assinatura técnica. Operações só são concluídas após resposta persistida do servidor.

Usar `data-theme` e `ThemeToggle` existentes. A chave de armazenamento de tema permanece igual por compatibilidade. Manter foco visível, preferência de movimento reduzido e controles acessíveis por teclado. Aplicar os mesmos tokens a todos os módulos.

A fotografia de manutenção é ilustrativa e licenciada; não representa instalações da Alljet. Origem, licença, recursos e pendências: `docs/brand-assets.md`. Não exibir contatos ou políticas da antiga empresa como se pertencessem à Alljet.
