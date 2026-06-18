// CRM memory: merged view of everything collected about a contact across
// channels. Used by AI prompts so the assistant never re-asks known data.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export interface ContactMemory {
  name?: string;
  email?: string;
  phone?: string;
  address?: string;
  budget?: string;
  projectType?: string;
  appointmentAt?: string;
  proposalAmountCents?: number;
  invoiceAmountCents?: number;
  raw: Record<string, any>;
}

export const getContactMemory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { contactId: string }) => z.object({ contactId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<ContactMemory> => {
    const { supabase, userId } = context;
    const [{ data: contact }, { data: appt }, { data: prop }, { data: inv }] = await Promise.all([
      supabase.from("contacts").select("*").eq("id", data.contactId).eq("owner_id", userId).maybeSingle(),
      supabase.from("appointments").select("scheduled_at").eq("contact_id", data.contactId).order("scheduled_at", { ascending: false }).limit(1).maybeSingle(),
      supabase.from("proposals").select("amount_cents").eq("contact_id", data.contactId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      supabase.from("invoices").select("amount_cents").eq("contact_id", data.contactId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    const c: any = contact || {};
    const ld = (c.lead_data || {}) as Record<string, any>;
    const cd = (c.collected_data || {}) as Record<string, any>;
    const merged = { ...ld, ...cd };
    return {
      name: c.name || merged.full_name || merged.name,
      email: c.email || merged.email,
      phone: c.phone || merged.phone,
      address: merged.address,
      budget: merged.budget,
      projectType: c.service_interest || merged.project_type,
      appointmentAt: appt?.scheduled_at ?? undefined,
      proposalAmountCents: prop?.amount_cents ?? undefined,
      invoiceAmountCents: inv?.amount_cents ?? undefined,
      raw: merged,
    };
  });
