import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const LEAD_SOURCES = [
  "whatsapp","facebook","meta_lead_ads","messenger","instagram",
  "linkedin","linkedin_lead_forms","website","webhook","api","manual","email",
] as const;

export const createLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    name: z.string().trim().min(1).max(120),
    phone: z.string().trim().min(4).max(40),
    email: z.string().trim().email().max(200).optional().or(z.literal("")).transform((v) => v || undefined),
    company_name: z.string().trim().max(200).optional(),
    service_interest: z.string().trim().max(200).optional(),
    lead_source: z.enum(LEAD_SOURCES).default("manual"),
    inquiry_at: z.string().datetime().optional(),
    lead_stage: z.string().max(40).optional(),
    notes: z.string().max(4000).optional(),
    tags: z.array(z.string().max(40)).max(20).optional(),
    assigned_agent: z.string().uuid().optional().nullable(),
    campaign_name: z.string().max(120).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const now = new Date().toISOString();
    const row = {
      owner_id: context.userId,
      name: data.name,
      phone: data.phone,
      email: data.email ?? null,
      company_name: data.company_name ?? null,
      service_interest: data.service_interest ?? null,
      lead_source: data.lead_source,
      lead_source_at: data.inquiry_at ?? now,
      lead_stage: data.lead_stage ?? "new",
      notes: data.notes ?? null,
      tags: data.tags ?? [],
      assigned_agent: data.assigned_agent ?? null,
      campaign_name: data.campaign_name ?? null,
      channel: data.lead_source,
      // Kick off the non-booked-lead nurture sequence (1h → 24h → 72h → 7d).
      followup_stage: "1h",
      next_followup_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    };
    const existing = await context.supabase.from("contacts")
      .select("id, name").eq("owner_id", context.userId).eq("phone", data.phone).maybeSingle();
    if (existing.data) {
      throw new Error(`A lead with phone ${data.phone} already exists${existing.data.name ? ` (${existing.data.name})` : ""}. Open that lead to update it.`);
    }
    const { data: ins, error } = await context.supabase.from("contacts").insert(row).select("id").single();
    if (error) throw new Error(error.message);
    return { ok: true, contact_id: ins.id, created: true };
  });

export const getLeadAnalytics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const [contactsRes, apptsRes] = await Promise.all([
      supabase.from("contacts").select("lead_source, service_interest, lead_stage, qualification, created_at").eq("owner_id", userId),
      supabase.from("appointments").select("id, status").eq("owner_id", userId).gte("created_at", since),
    ]);
    const contacts = contactsRes.data ?? [];
    const bySource: Record<string, number> = {};
    const byService: Record<string, number> = {};
    let qualified = 0; let won = 0;
    for (const c of contacts) {
      const src = (c.lead_source as string) || "manual";
      bySource[src] = (bySource[src] ?? 0) + 1;
      const svc = (c.service_interest as string) || "Unspecified";
      byService[svc] = (byService[svc] ?? 0) + 1;
      if (c.qualification === "qualified" || ["qualified","appointment_scheduled","proposal_sent","invoice_sent","deposit_paid","project_active","won"].includes(c.lead_stage as string)) qualified++;
      if (c.lead_stage === "won") won++;
    }
    const total = contacts.length;
    const appts = apptsRes.data ?? [];
    const appointmentsBooked = appts.filter((a) => ["requested","confirmed","completed"].includes(a.status as string)).length;
    return {
      total,
      qualified,
      won,
      conversionRate: total ? Math.round((won / total) * 100) : 0,
      appointmentsBooked,
      bySource,
      byService,
    };
  });

export const listAssignableAgents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: members } = await supabaseAdmin.from("team_members")
      .select("member_user_id, role").eq("workspace_owner_id", context.userId);
    const ids = [context.userId, ...((members ?? []).map((m: any) => m.member_user_id))];
    const { data: profiles } = await supabaseAdmin.from("profiles")
      .select("id, display_name").in("id", ids);
    const profMap = new Map((profiles ?? []).map((p: any) => [p.id, p.display_name]));
    const agents = await Promise.all(ids.map(async (id) => {
      let email: string | undefined;
      try { const { data } = await supabaseAdmin.auth.admin.getUserById(id); email = data.user?.email ?? undefined; } catch {}
      return {
        id,
        name: profMap.get(id) || email || id.slice(0,8),
        email,
        is_owner: id === context.userId,
      };
    }));
    return { agents };
  });

export const getWorkspaceWebhook = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    let { data } = await supabase.from("workspace_webhook_tokens")
      .select("token, created_at, rotated_at").eq("owner_id", userId).maybeSingle();
    if (!data) {
      const ins = await supabase.from("workspace_webhook_tokens").insert({ owner_id: userId })
        .select("token, created_at, rotated_at").single();
      if (ins.error) throw new Error(ins.error.message);
      data = ins.data;
    }
    return { workspace_id: userId, token: data!.token, created_at: data!.created_at, rotated_at: data!.rotated_at };
  });

export const rotateWorkspaceWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const newToken = Array.from(crypto.getRandomValues(new Uint8Array(24)))
      .map((b) => b.toString(16).padStart(2, "0")).join("");
    const { error } = await supabaseAdmin.from("workspace_webhook_tokens")
      .upsert({ owner_id: context.userId, token: newToken, rotated_at: new Date().toISOString() }, { onConflict: "owner_id" });
    if (error) throw new Error(error.message);
    return { ok: true, token: newToken };
  });
