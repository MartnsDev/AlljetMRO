import "server-only";
import { audit } from "./audit";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
export async function failure(error: unknown) {
  const code = error instanceof Error ? error.message : "INTERNAL";
  const map: Record<string, [number, string]> = {
    UNAUTHORIZED: [401, "Não foi possível validar o acesso. Entre novamente."],
    REAUTH_REQUIRED: [
      403,
      "Confirme o acesso administrativo antes de continuar.",
    ],
    DOCUMENT_PENDING: [403, "Arquivo aguardando verificação de segurança."],
    DOCUMENTS_UNAVAILABLE: [
      503,
      "O envio e o download de arquivos ainda não estão disponíveis neste ambiente.",
    ],
    PAYLOAD_TOO_LARGE: [413, "O envio excedeu o tamanho permitido."],
    FORBIDDEN: [403, "Operação não autorizada."],
    CSRF: [403, "Origem da requisição inválida."],
    INVALID_PIN: [403, "Senha ou confirmação inválida."],
    RATE_LIMIT: [429, "Muitas tentativas. Aguarde 15 minutos."],
    PIN_CONFIGURATION_INVALID: [
      503,
      "A configuração da senha precisa ser refeita pelo proprietário usando o comando de configuração no terminal.",
    ],
    PIN_NOT_CONFIGURED: [
      503,
      "A senha geral ainda não foi definida. Conclua o primeiro acesso.",
    ],
    DEVICE_REQUIRED: [
      401,
      "Autorize este dispositivo antes de entrar com a senha.",
    ],
    PIN_ALREADY_CONFIGURED: [
      409,
      "A senha já foi definida. Continue autorizando este dispositivo.",
    ],
    INVALID_BOOTSTRAP: [
      403,
      "O código de primeiro acesso não confere. Copie o código privado completo e tente novamente.",
    ],
    BOOTSTRAP_USED: [
      403,
      "Este código de recuperação já foi utilizado. Solicite um novo ao proprietário.",
    ],
    LOCAL_SETUP_ONLY: [
      403,
      "A definição inicial pelo navegador está disponível somente no ambiente local. Configure PIN_HASH no ambiente de hospedagem.",
    ],
    SETUP_WRITE_FAILED: [
      503,
      "Não foi possível salvar a senha no ambiente local. Use o comando de configuração no terminal.",
    ],
    SETUP_BUSY: [
      409,
      "Outra configuração está em andamento. Aguarde alguns segundos e tente novamente.",
    ],
    SETUP_REQUIRED: [503, "Configuração do servidor pendente."],
    CONFLICT: [
      409,
      "Registro alterado por outra operação, revise antes de salvar.",
    ],
    UNAVAILABLE: [
      409,
      "Item indisponível ou com condição/documentação pendente.",
    ],
    INSUFFICIENT_STOCK: [409, "Saldo disponível insuficiente."],
    INVALID_SCAN: [
      400,
      "Etiqueta inválida. Use um código de até 100 caracteres ou o QR Code de uma ficha deste sistema.",
    ],
    SCAN_UNAVAILABLE: [
      503,
      "Não foi possível consultar os registros. Confira a conexão e tente novamente.",
    ],
    INVALID_OPERATION: [400, "Operação inválida. Confira os campos."],
    PART_IDENTIFIER_CONFLICT: [
      409,
      "Já existe este P/N para o fabricante informado ou este número de série no catálogo. Confira a ficha existente antes de repetir.",
    ],
    PART_IDENTITY_IMMUTABLE: [
      409,
      "P/N, fabricante e série preservam a identidade e o histórico. Cadastre outra identificação em vez de alterar esta.",
    ],
    PART_REFERENCE_INVALID: [
      409,
      "O catálogo, local ou documento está arquivado ou indisponível. Atualize a ficha e confira a referência.",
    ],
    DOCUMENT_LINK_EXISTS: [409, "Este documento já está vinculado à ficha."],
    DOCUMENT_UPLOAD_UNCERTAIN: [
      503,
      "Não foi possível confirmar o envio. Mantenha o arquivo selecionado e tente confirmar novamente; a mesma operação será conferida antes de repetir o armazenamento.",
    ],
    NOT_FOUND: [404, "Registro não encontrado."],
    EMAIL_DISABLED: [503, "O envio de e-mail ainda não está configurado."],
  };
  const [status, message] =
    error instanceof SyntaxError
      ? [400, "Requisição inválida. Confira os dados enviados."]
      : error instanceof ZodError
        ? [400, error.issues.map((i) => i.message).join("; ")]
        : (map[code] ?? [
            500,
            "Não foi possível concluir a operação. Consulte o suporte.",
          ]);
  if (status === 500)
    console.error(
      JSON.stringify({
        event: "request_failed",
        code: "INTERNAL",
        at: new Date().toISOString(),
      }),
    );
  if (status !== 429)
    await audit(
      status === 401 || status === 403 ? "access_denied" : "request_failed",
      null,
      "security",
      null,
      status >= 500 ? "failed" : "denied",
    );
  return NextResponse.json(
    { error: message },
    {
      status,
      headers: {
        "Cache-Control": "private, no-store",
        ...(status === 429 ? { "Retry-After": "900" } : {}),
      },
    },
  );
}
