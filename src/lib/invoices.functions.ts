// Invoice CRUD + payment link helpers for the workspace.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

const lineItemSchema = z.object({
  description: z.string().min(1).max(500),
  qty: z.number().min(0).max(100000),
  unit_price_cents: z.number().int().min(0),
});

export const listInvoices = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context;
    const { data, error } = await supabase
      .from("invoices")
      .select("*, contacts(id, name, email, phone)")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return { invoices: data ?? [] };
  });

export const createInvoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    contact_id?: string;
    number?: string;
    currency?: string;
    line_items: Array<{ description: string; qty: number; unit_price_cents: number }>;
    notes?: string;
    due_at?: string;
  }) => d)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const items = z.array(lineItemSchema).min(1).max(50).parse(data.line_items);
    const amount_cents = items.reduce((s, i) => s + Math.round(i.qty * i.unit_price_cents), 0);
    const { data: row, error } = await supabase
      .from("invoices")
      .insert({
        owner_id: userId,
        contact_id: data.contact_id ?? null,
        number: data.number ?? `INV-${Date.now().toString(36).toUpperCase()}`,
        currency: (data.currency ?? "USD").toUpperCase(),
        line_items: items,
        amount_cents,
        notes: data.notes ?? null,
        due_at: data.due_at ?? null,
        status: "draft",
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return { invoice: row };
  });

export const updateInvoiceStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; status: "draft" | "sent" | "paid" | "void" | "failed"; payment_url?: string }) => d)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const patch: { status: typeof data.status; sent_at?: string; paid_at?: string; payment_url?: string } = { status: data.status };
    if (data.status === "sent") patch.sent_at = new Date().toISOString();
    if (data.status === "paid") patch.paid_at = new Date().toISOString();
    if (data.payment_url) patch.payment_url = data.payment_url;
    const { error } = await supabase.from("invoices").update(patch).eq("id", data.id);
    if (error) throw new Error(error.message);
    if (data.status === "paid") {
      try {
        const { onInvoicePaid } = await import("@/lib/crm-automation.server");
        await onInvoicePaid(userId, data.id);
      } catch (e) { console.error("[crm-automation] manual paid hook failed", e); }
    }
    return { ok: true };
  });

export const deleteInvoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase.from("invoices").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
