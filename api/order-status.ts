import { confirm } from "../server/ledger.js";
import { FleecaError } from "../server/fleeca.js";
import { json, readJson } from "../server/http.js";
import { openOrder, OrderError } from "../server/orders.js";

/**
 * Confirma un pedido al volver de Fleeca. Nunca se confía en la redirección del navegador:
 * se comprueba la firma del pedido y se pregunta a Fleeca por el estado y el importe reales.
 */
export async function POST(request: Request): Promise<Response> {
  let body: any;
  try { body = await readJson(request); } catch { return json({ error: "Solicitud no válida." }, 400); }
  try {
    const order = openOrder(body?.order);
    const payment = await confirm(order, body?.announce === true);
    const { status } = payment;
    return json({ status, ref: order.ref, total: order.total, lines: order.lines, customer: { name: order.customer.name, delivery: order.customer.delivery }, sandbox: payment.sandbox });
  } catch (error) {
    if (error instanceof OrderError) return json({ error: error.message }, 400);
    if (error instanceof FleecaError) return json({ error: error.message }, 502);
    console.error(error);
    return json({ error: "No pudimos comprobar el pago." }, 500);
  }
}
