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
    REPORT_TOO_LARGE: [
      413,
      "Dados extensos demais para PDF. Consulte a ficha e os relatórios CSV.",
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
    INVENTORY_CLOSED: [
      409,
      "Este inventário está encerrado. Abra outra sessão para novas contagens.",
    ],
    INVENTORY_ITEM_CLOSED: [
      409,
      "Esta contagem já foi conciliada. Consulte seu histórico.",
    ],
    INVENTORY_ITEM_CHANGED: [
      409,
      "A contagem foi revista por outro operador. Atualize a ficha antes de conciliar.",
    ],
    INVENTORY_STOCK_CHANGED: [
      409,
      "O lote foi movimentado depois da leitura. Atualize a ficha e faça uma nova contagem física.",
    ],
    INVENTORY_LOCATION_INVALID: [
      409,
      "O lote não pertence ao local deste inventário ou o local está indisponível.",
    ],
    INVENTORY_ALREADY_COUNTED: [
      409,
      "Este lote já foi contado nesta sessão. Use Registrar recontagem para corrigir a contagem pendente.",
    ],
    INVENTORY_RESERVED: [
      409,
      "A quantidade encontrada é menor que o saldo reservado. Confira as reservas antes de conciliar.",
    ],
    INVENTORY_CHANGED: [
      409,
      "Esta sessão recebeu contagens depois da abertura da tela. Atualize a ficha antes de encerrar.",
    ],
    INVENTORY_EMPTY: [
      409,
      "Registre e concilie ao menos uma contagem antes de encerrar.",
    ],
    INVENTORY_PENDING: [
      409,
      "Existem contagens pendentes. Concilie ou reconte antes de encerrar.",
    ],
    INVENTORY_UNAVAILABLE: [
      503,
      "A atualização de segurança do inventário ainda não está disponível neste ambiente.",
    ],
    STOCK_CHANGED: [
      409,
      "O lote mudou depois da abertura da tela. Atualize a ficha e confira o recebimento antes de liberar o material.",
    ],
    STOCK_REFERENCE_INVALID: [
      409,
      "O catálogo, local ou vínculo informado está arquivado ou indisponível. Atualize a ficha.",
    ],
    STOCK_RESERVATION_CHANGED: [
      409,
      "A reserva não está mais ativa neste lote ou sua quantidade não confere. Atualize a ficha.",
    ],
    STOCK_DESTINATION_CONFLICT: [
      409,
      "O lote no destino possui identificação, procedência, condição ou datas diferentes. Confira os dois lotes antes de transferir.",
    ],
    STOCK_BALANCE_INVALID: [
      409,
      "O lote possui saldo inválido e exige conferência antes de movimentar.",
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
    COMPONENT_POSITION_REQUIRED: [
      400,
      "Informe uma posição de instalação válida.",
    ],
    COMPONENT_POSITION_OCCUPIED: [
      409,
      "A posição já possui um componente instalado. Use Substituir componente.",
    ],
    COMPONENT_REMOVE_FIRST: [
      409,
      "Registre a remoção antes de mudar a aeronave ou posição.",
    ],
    COMPONENT_WORK_ORDER: [
      409,
      "A ordem de serviço deve estar aberta e pertencer à aeronave.",
    ],
    COMPONENT_EVIDENCE: [
      409,
      "Vincule à peça o documento que comprova os dados técnicos.",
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
    TOOL_CHECKOUT_CHANGED: [
      409,
      "Esta retirada já foi devolvida ou substituída. Atualize a ficha antes de continuar.",
    ],
    TOOL_LOCATION_INVALID: [
      409,
      "Escolha um local ativo e não arquivado para a guarda da ferramenta.",
    ],
    TOOL_DUE_IN_PAST: [
      400,
      "O retorno previsto precisa ser posterior ao momento da retirada.",
    ],
    PART_TRACKING_UNAVAILABLE: [
      503,
      "O cadastro com localização e histórico aguarda a atualização do banco neste ambiente.",
    ],
    PART_LOCATION_INVALID: [409, "Escolha uma localização ativa para a peça."],
    PART_LOCATION_PHOTO_REQUIRED: [
      400,
      "Inclua uma foto da peça e uma do novo local.",
    ],
    PART_EXTERNAL_CUSTODY: [
      409,
      "A peça está em custódia externa. Registre o retorno pela remessa antes de alterar o local interno.",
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
