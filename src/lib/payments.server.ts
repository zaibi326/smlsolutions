// Stripe-based payment helpers. Activates when STRIPE_SECRET_KEY is configured.
// Falls back to manual payment_url entry when missing.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const STRIPE_API = "https://api.stripe.com/v1";

function form(o: Record<string, string | number | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) {
    if (v !== undefined && v !== null) p.append(k, String(v));
  }
  return p;
}

export async function createStripeCheckoutForInvoice(invoiceId: string, origin: string) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY not configured");

  const { data: inv, error } = await supabaseAdmin
    .from("invoices").select("*, contacts(email, name)").eq("id", invoiceId).maybeSingle();
  if (error || !inv) throw new Error("Invoice not found");

  const params: Record<string, string | number | undefined> = {
    mode: "payment",
    "line_items[0][quantity]": 1,
    "line_items[0][price_data][currency]": inv.currency.toLowerCase(),
    "line_items[0][price_data][unit_amount]": inv.amount_cents,
    "line_items[0][price_data][product_data][name]": `Invoice ${inv.number ?? inv.id.slice(0, 8)}`,
    success_url: `${origin}/invoice-success?id=${inv.id}`,
    cancel_url: `${origin}/invoice-cancelled?id=${inv.id}`,
    "metadata[invoice_id]": inv.id,
    "metadata[owner_id]": inv.owner_id,
  };
  const contactEmail = (inv as unknown as { contacts?: { email?: string } }).contacts?.email;
  if (contactEmail) params.customer_email = contactEmail;

  const r = await fetch(`${STRIPE_API}/checkout/sessions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: form(params).toString(),
  });
  if (!r.ok) throw new Error(`Stripe ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const session = await r.json() as { id: string; url: string };

  await supabaseAdmin.from("invoices").update({
    stripe_checkout_session_id: session.id,
    payment_url: session.url,
    status: "sent",
    sent_at: new Date().toISOString(),
  }).eq("id", inv.id);

  return { url: session.url };
}

export async function markInvoicePaidFromWebhook(sessionId: string, paymentIntentId?: string) {
  const { data: inv } = await supabaseAdmin
    .from("invoices").select("id, owner_id").eq("stripe_checkout_session_id", sessionId).maybeSingle();
  if (!inv) return { ok: false };
  await supabaseAdmin.from("invoices").update({
    status: "paid",
    paid_at: new Date().toISOString(),
    stripe_payment_intent_id: paymentIntentId ?? null,
  }).eq("id", inv.id);
  await supabaseAdmin.from("payment_events").insert({
    owner_id: inv.owner_id,
    invoice_id: inv.id,
    event_type: "invoice.paid",
    provider: "stripe",
    payload: { sessionId, paymentIntentId },
  });
  // Auto-create project + advance stage to project_active.
  try {
    const { onInvoicePaid } = await import("@/lib/crm-automation.server");
    await onInvoicePaid(inv.owner_id, inv.id);
  } catch (e) { console.error("[crm-automation] onInvoicePaid failed", e); }
  return { ok: true, invoiceId: inv.id, ownerId: inv.owner_id };
}
