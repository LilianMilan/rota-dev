import type { Handler } from "@netlify/functions";
import { timingSafeEqual } from "node:crypto";
import { grantLifetime } from "./_grant-pro.js";
import { isPixPaid, type AsaasPayment } from "./_asaas.js";

const json = (statusCode: number, body: unknown) => ({
  statusCode,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

function tokenMatches(received: string | undefined, expected: string): boolean {
  if (!received) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Webhook do Asaas (Pix). O Asaas manda o token configurado no painel no
// header "asaas-access-token"; sem ele batendo, ignora a requisição.
export const handler: Handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "Método não permitido." });

  const expected = process.env.ASAAS_WEBHOOK_TOKEN;
  if (!expected || !tokenMatches(event.headers["asaas-access-token"], expected)) {
    return json(401, { error: "Token inválido." });
  }

  const body = event.isBase64Encoded
    ? Buffer.from(event.body || "", "base64").toString("utf8")
    : (event.body || "");
  const { event: type, payment } = JSON.parse(body || "{}") as { event?: string; payment?: AsaasPayment };

  if (type === "PAYMENT_RECEIVED" && payment && isPixPaid(payment) && payment.externalReference) {
    try {
      const granted = await grantLifetime(payment.externalReference);
      // Sem usuário pra liberar: reenviar não resolve e travaria a fila dos
      // outros clientes. Confirma e deixa no log pra resolver manualmente.
      if (!granted) {
        console.error("[asaas-webhook] PAGAMENTO SEM USUÁRIO, resolver manualmente:", payment.externalReference, payment.id);
      }
    } catch (err) {
      // Falha temporária → 500 pro Asaas reenviar depois.
      console.error("[asaas-webhook] erro ao liberar o Pro:", err instanceof Error ? err.message : err, payment.id);
      return json(500, { error: "Erro ao processar o pagamento." });
    }
  }

  // Demais eventos: só confirma o recebimento (o Asaas pausa a fila após 15 falhas).
  return json(200, { received: true });
};
