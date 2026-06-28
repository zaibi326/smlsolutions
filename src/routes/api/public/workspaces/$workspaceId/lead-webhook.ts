// Per-workspace website lead webhook. URL embeds the workspace id and a
// secret token is supplied via header or query param. On success the lead
// is created/upserted as a contact + lead record + pipeline entry.
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const Body = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  full_name: z.string().trim().min(1).max(200).optional(),
  phone: z.string().trim().min(4).max(40),
  email: z.string().trim().email().max(255).optional(),
  company: z.string().trim().max(200).optional(),
  company_name: z.string().trim().max(200).optional(),
  service: z.string().trim().max(200).optional(),
  service_interest: z.string().trim().max(200).optional(),
  source: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(4000).optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  campaign: z.string().max(120).optional(),
}).passthrough();

function json(body: any, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  });
}

export const Route = createFileRoute("/api/public/workspaces/$workspaceId/lead-webhook")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, X-Webhook-Token, Authorization",
        },
      }),
      POST: async ({ request, params }) => {
        const workspaceId = params.workspaceId;
        const url = new URL(request.url);
        const token = request.headers.get("x-webhook-token")
          || (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "")
          || url.searchParams.get("token")
          || "";
        if (!token) return json({ error: "Missing token" }, 401);

        const { data: row } = await supabaseAdmin.from("workspace_webhook_tokens")
          .select("owner_id").eq("owner_id", workspaceId).eq("token", token).maybeSingle();
        if (!row) return json({ error: "Invalid workspace or token" }, 401);

        let raw: any;
        try { raw = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
        const parsed = Body.safeParse(raw);
        if (!parsed.success) return json({ error: "Validation failed", issues: parsed.error.issues }, 400);
        const b = parsed.data;

        const payload = {
          owner_id: workspaceId,
          phone: b.phone,
          name: b.full_name ?? b.name ?? null,
          email: b.email ?? null,
          company_name: b.company_name ?? b.company ?? null,
          service_interest: b.service_interest ?? b.service ?? null,
          lead_source: b.source || "website",
          lead_source_at: new Date().toISOString(),
          campaign_name: b.campaign ?? null,
          channel: "website",
          lead_stage: "new",
          tags: b.tags ?? [],
          notes: b.notes ?? null,
          // Kick off non-booked-lead nurture sequence (1h → 24h → 72h → 7d).
          followup_stage: "1h",
          next_followup_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        };

        const { data, error } = await supabaseAdmin.from("contacts")
          .upsert(payload, { onConflict: "owner_id,phone" as any })
          .select("id").single();
        if (error) return json({ error: error.message }, 500);
        return json({ ok: true, contact_id: data.id });
      },
    },
  },
});
