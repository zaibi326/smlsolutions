// LinkedIn Lead Sync push endpoint. Authenticated via shared bearer token
// (LINKEDIN_LEAD_SYNC_TOKEN). LinkedIn's API does not natively HMAC-sign
// pushes, so we rely on a shared secret + workspace identifier in body.
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const Body = z.object({
  workspace_id: z.string().uuid(),
  campaign: z.string().max(120).optional(),
  leads: z.array(z.object({
    full_name: z.string().max(120).optional(),
    email: z.string().email().max(255).optional(),
    phone: z.string().min(4).max(40),
    company: z.string().max(120).optional(),
    job_title: z.string().max(120).optional(),
  })).min(1).max(100),
});

export const Route = createFileRoute("/api/public/hooks/linkedin-lead-forms")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
        const expected = process.env.LINKEDIN_LEAD_SYNC_TOKEN;
        if (!expected || token !== expected) {
          return new Response("unauthorized", { status: 401 });
        }
        let raw: any;
        try { raw = await request.json(); } catch { return new Response("bad json", { status: 400 }); }
        const parsed = Body.safeParse(raw);
        if (!parsed.success) {
          return Response.json({ error: "invalid", issues: parsed.error.issues }, { status: 400 });
        }
        const { workspace_id, campaign, leads } = parsed.data;
        const rows = leads.map((l) => ({
          owner_id: workspace_id,
          phone: l.phone,
          name: l.full_name ?? null,
          email: l.email ?? null,
          service_interest: l.job_title ?? null,
          lead_source: "linkedin_lead_forms",
          lead_source_at: new Date().toISOString(),
          campaign_name: campaign ?? l.company ?? null,
          channel: "linkedin",
          lead_stage: "new",
        }));
        const { error } = await supabaseAdmin.from("contacts").upsert(rows, { onConflict: "owner_id,phone" as any });
        if (error) return Response.json({ error: error.message }, { status: 500 });
        return Response.json({ ok: true, count: rows.length });
      },
    },
  },
});
