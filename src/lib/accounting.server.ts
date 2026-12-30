// Hands won deals and invoices to outside accounting software: builds the
// payload, sends the signed webhook, and records what the software reports back.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { billingOf, invoiceTotals, missingForEInvoice, readLine, sellerOf } from "./client-details";
import { emitEvent, type WebhookEvent } from "./webhooks-out.server";

function party(name: string | null | undefined, details: Record<string, string>, extra: Record<string, unknown> = {}) {
  return {
    name: details.legal_name || name || null,
    trn: details.trn ?? null,
    trade_licence: details.trade_licence ?? null,
    peppol_id: details.peppol_id ?? null,
    address: details.address ?? null,
    city: details.city ?? null,
    country: details.country ?? null,
    ...extra,
  };
}

export async function buildInvoices(ownerId: string, filter: { id?: string; status?: string; since?: string; limit?: number }) {
  let q = supabaseAdmin
    .from("invoices")
    .select("*, contacts(id, name, email, phone, company_name, lead_data)")
    .eq("owner_id", ownerId)
    .order("updated_at", { ascending: true })
    .limit(filter.limit ?? 100);
  if (filter.id) q = q.eq("id", filter.id);
  if (filter.status) q = q.eq("status", filter.status);
  if (filter.since) q = q.gt("updated_at", filter.since);
  const [{ data: rows, error }, { data: profile }] = await Promise.all([
    q,
    supabaseAdmin.from("business_profiles").select("business_name, social_links").eq("owner_id", ownerId).maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  const seller = sellerOf(profile);
  return (rows ?? []).map((inv) => {
    const c = inv.contacts as any;
    const buyer = billingOf(c);
    const lines = ((inv.line_items as any[]) ?? []).map(readLine);
    const totals = invoiceTotals(lines);
    return {
      id: inv.id,
      number: inv.number,
      status: inv.status,
      currency: inv.currency,
      issue_date: (inv.sent_at ?? inv.created_at).slice(0, 10),
      due_date: inv.due_at?.slice(0, 10) ?? null,
      paid_at: inv.paid_at,
      updated_at: inv.updated_at,
      notes: inv.notes,
      seller: party(null, seller),
      buyer: party(c?.company_name || c?.name, buyer, { contact_id: c?.id ?? null, email: c?.email ?? null, phone: c?.phone ?? null }),
      lines: lines.map((l) => ({
        description: l.description,
        quantity: l.qty,
        unit_price: l.unit_price_cents / 100,
        tax_rate: l.tax_rate,
        net: Math.round(l.qty * l.unit_price_cents) / 100,
      })),
      net: totals.net_cents / 100,
      tax: totals.tax_cents / 100,
      total: totals.total_cents / 100,
      missing: missingForEInvoice(seller, { ...buyer, legal_name: buyer.legal_name || c?.company_name || "" }),
    };
  });
}

/** Best effort: a slow or broken endpoint never stops the action that caused it. */
export async function notifyInvoice(ownerId: string, invoiceId: string, event: Extract<WebhookEvent, `invoice.${string}`>) {
  try {
    const [invoice] = await buildInvoices(ownerId, { id: invoiceId });
    if (invoice) await emitEvent(ownerId, event, { invoice });
  } catch (e) {
    console.error("[accounting] notifyInvoice failed", e);
  }
}

/** Stage webhooks plus the workflows that wait for a stage. */
export async function onStageChanged(ownerId: string, contactId: string, from: string | null, to: string) {
  if (from === to) return;
  try {
    const { data: contact } = await supabaseAdmin.from("contacts").select("*").eq("id", contactId).eq("owner_id", ownerId).maybeSingle();
    if (!contact) return;
    const { runWorkflowsForEvent } = await import("./workflows.server");
    await runWorkflowsForEvent(ownerId, "lead_stage_changed", {
      contactId, contact, payload: { new_stage: to, previous_stage: from },
    });
    const payload = { contact, from, to, billing: billingOf(contact) };
    await emitEvent(ownerId, "lead.stage_changed", payload);
    if (to === "qualified") await emitEvent(ownerId, "lead.qualified", payload);
    if (to === "won") await emitEvent(ownerId, "lead.won", payload);
  } catch (e) {
    console.error("[accounting] onStageChanged failed", e);
  }
}

export type AccountingUpdate = {
  id: string;
  status?: "issued" | "rejected" | "paid" | "void";
  external_number?: string;
  message?: string;
};

export async function applyAccountingUpdate(ownerId: string, u: AccountingUpdate) {
  const { data: inv, error } = await supabaseAdmin
    .from("invoices").select("id, number, status").eq("id", u.id).eq("owner_id", ownerId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!inv) return null;

  const { error: logError } = await supabaseAdmin.from("payment_events").insert({
    owner_id: ownerId,
    invoice_id: inv.id,
    event_type: `accounting.${u.status ?? "updated"}`,
    provider: "accounting",
    payload: { external_number: u.external_number ?? null, message: u.message ?? null },
  });
  if (logError) throw new Error(logError.message);

  const now = new Date().toISOString();
  // A paid invoice only changes when the accounting side voids it.
  const patch =
    u.status === "paid" && inv.status !== "paid" ? { status: "paid", paid_at: now }
    : u.status === "void" ? { status: "void" }
    : u.status === "issued" && inv.status === "draft" ? { status: "sent", sent_at: now }
    : null;
  if (patch) {
    const { error: upError } = await supabaseAdmin.from("invoices").update(patch).eq("id", inv.id);
    if (upError) throw new Error(upError.message);
  }
  if (patch?.status === "paid") {
    const { onInvoicePaid } = await import("./crm-automation.server");
    await onInvoicePaid(ownerId, inv.id);
  }
  if (u.status === "rejected") {
    const { emitNotification } = await import("./notifications.server");
    await emitNotification({
      ownerId, type: "system",
      title: `Invoice ${inv.number ?? ""} rejected by accounting software`,
      body: u.message ?? null, link: "/invoices", metadata: { invoice_id: inv.id },
    });
  }
  return { ok: true, id: inv.id, status: patch?.status ?? inv.status };
}
