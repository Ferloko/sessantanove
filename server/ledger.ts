import { createClient } from "@supabase/supabase-js";
import { getPayment, fleecaConfig } from "./fleeca.js";
import { describeOrder, type Order } from "./orders.js";
import { notifyDiscord } from "./http.js";

export function ledger() {
  if (process.env.SN_ORDERS_ENABLED !== "1") return null;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!key) throw new Error("Falta SUPABASE_SERVICE_ROLE_KEY");
  const url = process.env.SUPABASE_URL?.trim();
  if (!url) throw new Error("Falta SUPABASE_URL");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }).from("sn_orders");
}

export async function register(order: Order) {
  const table = ledger();
  if (!table) return;
  const { error } = await table.insert({ payment_id: order.paymentId, details: order, sandbox: !fleecaConfig().live });
  if (error) throw error;
}

export async function confirm(order: Order, announce: boolean) {
  const payment = await getPayment(order.paymentId);
  const id = order.paymentId;
  if (payment.status === "paid" && (payment.amount !== order.total || (fleecaConfig().live && payment.sandbox))) {
    payment.status = "failed";
  }
  const table = ledger();
  if (table && payment.status !== "pending") {
    const { error } = await table.update({ status: payment.status }).eq("payment_id", id).neq("status", "paid");
    if (error) throw error;
  }
  if (payment.status !== "paid" || !announce || !process.env.DISCORD_WEBHOOK_URL?.trim()) return payment;

  // Solo un proceso reclama el aviso. Una reserva abandonada vence al minuto.
  const now = new Date().toISOString();
  if (table) {
    const cutoff = new Date(Date.now() - 60000).toISOString();
    const { data, error } = await table.update({ notice_claimed_at: now })
      .eq("payment_id", id).eq("notified", false)
      .or(`notice_claimed_at.is.null,notice_claimed_at.lt.${cutoff}`).select("payment_id");
    if (error) throw error;
    if (!data?.length) return payment;
  }
  const sent = await notifyDiscord(`✅ **PAGADO**${payment.sandbox ? " (prueba / sandbox)" : ""}\n${describeOrder(order)}\nPago Fleeca: ${id}`);
  if (table) {
    const { error } = await table.update({ notified: sent, notice_claimed_at: null })
      .eq("payment_id", id).eq("notice_claimed_at", now);
    if (error) console.error("Error al guardar el resultado del aviso", error.code);
  }
  return payment;
}
