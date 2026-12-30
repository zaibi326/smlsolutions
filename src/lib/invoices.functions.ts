// Invoices: list, create, change status, and the single-invoice view.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { billingOf, invoiceTotals, missingForEInvoice, readLine, sellerOf } from "./client-details";

const lineItemSchema = z.object({
  description: z.string().trim().min(1, "Every line needs a description").max(500),
  qty: z.number().positive().max(100000),
  unit_price_cents: z.number().int().min(0),
  tax_rate: z.number().min(0).max(100),
});

const createSchema = z.object({
  contact_id: z.string().uuid().optional(),
  currency: z.string().trim().length(3, "Currency must be 3 letters, such as AED").transform((c) => c.toUpperCase()),
  line_items: z.array(lineItemSchema).min(1).max(50),
  notes: z.string().max(4000).optional(),
  due_at: z.string().date().optional(),
});

export const listInvoices = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("invoices")
      .select("*, contacts(id, name, email, phone, company_name)")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return { invoices: data ?? [] };
  });

export const getInvoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const { data: inv, error } = await context.supabase
      .from("invoices")
      .select("*, contacts(id, name, email, phone, company_name, lead_data)")
      .eq("id", data.id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!inv) throw new Error("Invoice not found");
    const [{ data: profile }, { data: events }] = await Promise.all([
      context.supabase.from("business_profiles")
        .select("business_name, support_email, phone, website, social_links").eq("owner_id", inv.owner_id).maybeSingle(),
      context.supabase.from("payment_events")
        .select("event_type, payload, created_at").eq("invoice_id", inv.id).eq("provider", "accounting")
        .order("created_at", { ascending: false }).limit(20),
    ]);
    const contact = inv.contacts as any;
    const seller = sellerOf(profile);
    const buyer = billingOf(contact);
    const lines = ((inv.line_items as any[]) ?? []).map(readLine);
    const log = (events ?? []).map((e) => {
      const p = (e.payload ?? {}) as { external_number?: string | null; message?: string | null };
      return { status: e.event_type.replace("accounting.", ""), at: e.created_at, external_number: p.external_number ?? null, message: p.message ?? null };
    });
    return {
      id: inv.id, number: inv.number, status: inv.status, currency: inv.currency, notes: inv.notes,
      issued_at: inv.sent_at ?? inv.created_at, due_at: inv.due_at, paid_at: inv.paid_at,
      amount_cents: inv.amount_cents,
      seller: { ...seller, email: profile?.support_email ?? "", phone: profile?.phone ?? "" } as Record<string, string>,
      buyer: {
        ...buyer,
        legal_name: buyer.legal_name || contact?.company_name || contact?.name || "",
        email: contact?.email ?? "", phone: contact?.phone ?? "",
      } as Record<string, string>,
      contact_id: contact?.id ?? null,
      lines,
      totals: invoiceTotals(lines),
      missing: missingForEInvoice(seller, { ...buyer, legal_name: buyer.legal_name || contact?.company_name || "" }),
      external_number: log.find((e) => e.external_number)?.external_number ?? null,
      accounting: log,
    };
  });

export const createInvoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => createSchema.parse(d))
  .handler(async ({ context, data }) => {
    const { data: row, error } = await context.supabase
      .from("invoices")
      .insert({
        owner_id: context.userId,
        contact_id: data.contact_id ?? null,
        number: `INV-${Date.now().toString(36).toUpperCase()}`,
        currency: data.currency,
        line_items: data.line_items,
        amount_cents: invoiceTotals(data.line_items).total_cents,
        notes: data.notes || null,
        due_at: data.due_at ?? null,
        status: "draft",
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { id: row.id };
  });

export const updateInvoiceStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), status: z.enum(["sent", "paid", "void"]) }).parse(d))
  .handler(async ({ context, data }) => {
    const now = new Date().toISOString();
    const patch = {
      status: data.status,
      ...(data.status === "sent" && { sent_at: now }),
      ...(data.status === "paid" && { paid_at: now }),
    };
    const { data: row, error } = await context.supabase
      .from("invoices").update(patch).eq("id", data.id).select("owner_id").maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Invoice not found");
    if (data.status === "sent") {
      const { notifyInvoice } = await import("./accounting.server");
      await notifyInvoice(row.owner_id, data.id, "invoice.sent");
    }
    if (data.status === "paid") {
      try {
        const { onInvoicePaid } = await import("./crm-automation.server");
        await onInvoicePaid(row.owner_id, data.id);
      } catch (e) { console.error("[crm-automation] manual paid hook failed", e); }
    }
    return { ok: true };
  });

export const deleteInvoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase.from("invoices").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
