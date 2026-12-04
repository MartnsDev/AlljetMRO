# Versões instaladas

Obtidas dos pacotes locais e fixadas em package-lock.json. Atualizadas após configuração Supabase.

| Pacote                   | Versão instalada |
| ------------------------ | ---------------- |
| @node-rs/argon2          | 2.2.2            |
| @supabase/supabase-js    | 2.109.0          |
| @tanstack/react-table    | 9.3.1            |
| class-variance-authority | 0.7.1            |
| clsx                     | 2.1.1            |
| exceljs                  | 4.4.0            |
| lucide-react             | 1.61.0           |
| next                     | 16.5.0           |
| papaparse                | 5.7.0            |
| pdf-lib                  | 1.17.1           |
| qrcode                   | 1.5.4            |
| radix-ui                 | 1.8.1            |
| react                    | 19.3.1           |
| react-dom                | 19.3.1           |
| server-only              | 0.0.1            |
| tailwind-merge           | 3.7.0            |
| ws                       | 8.23.1           |
| zod                      | 4.6.7            |
| @playwright/test         | 1.64.1           |
| @tailwindcss/postcss     | 4.3.3            |
| @types/node              | 26.6.5           |
| @types/papaparse         | 5.5.2            |
| @types/qrcode            | 1.5.6            |
| @types/react             | 19.3.0           |
| @types/react-dom         | 19.3.0           |
| @types/ws                | 8.18.2           |
| eslint                   | 9.39.5           |
| eslint-config-next       | 16.5.0           |
| prettier                 | 3.9.10           |
| tailwindcss              | 4.3.3            |
| tsx                      | 4.23.15          |
| typescript               | 6.0.3            |
| vitest                   | 4.1.12           |

Revisão de segurança de 04/12/2026: runtime do projeto e CI alinhados em Node 24.x, compatível com o requisito do leitor de códigos. A validação local usa Node 24.23.0 e npm 11.21.3, obtidos da distribuição oficial com SHA-256 conferido. Instalação reproduzível: `npm ci --engine-strict`, sem ignorar peer dependencies. Produção não foi alterada nesta etapa.

Next.js e eslint-config-next estão alinhados em 16.5.0; ws em 8.23.1. ESLint 9.39.5 atende à faixa declarada pelo eslint-plugin-react incluído na configuração oficial do Next.js; o pacote ESLint 9 está descontinuado, pendência de modernização do lint sem perda das regras atuais. Detalhes e limites em NEXT_SECURITY_VALIDATION.md.
