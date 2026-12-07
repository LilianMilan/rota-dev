import type { Handler } from "@netlify/functions";
import { grantLifetime } from "./_grant-pro.js";
import { asaas, isPixPaid, type AsaasPayment } from "./_asaas.js";
import { getClerkId, unauthorized } from "./_auth.js";

const json = (statusCode: number, body: unknown) => ({
  statusCode,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

// Consultado pela tela do QR Code enquanto a pessoa paga. Confere o status
// direto no Asaas (fonte da verdade) e libera o Pro — serve de rede de
// segurança caso o webhook atrase.
export const handler: Handler = async (event) => {
  const clerkId = await getClerkId(event);
  if (!clerkId) return unauthorized();
  const paymentId = event.queryStringParameters?.payment_id;
  if (!paymentId) return json(400, { error: "payment_id é obrigatório." });

  try {
    const payment = await asaas<AsaasPayment>(`/payments/${encodeURIComponent(paymentId)}`);
    if (payment.externalReference !== clerkId) return json(404, { error: "Pagamento não encontrado." });

    const paid = isPixPaid(payment);
    // Só responde "pago" se o Pro foi mesmo liberado.
    if (paid && !(await grantLifetime(clerkId))) {
      console.error("[pix-status] pagamento sem usuário:", clerkId, payment.id);
      return json(500, { error: "Pagamento recebido, mas não foi possível liberar o acesso. Fale com o suporte." });
    }

    return json(200, { paid, status: payment.status });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro desconhecido";
    return json(500, { error: message });
  }
};
