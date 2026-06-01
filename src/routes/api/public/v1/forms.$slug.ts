// Website form submission endpoint. Validates origin + honeypot, creates contact.
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const Body = z.object({
  name: z.string().min(1).max(120).optional(),
  email: z.string().email().max(255).optional(),
  phone: z.string().min(4).max(40),
  company: z.string().max(120).optional(),
  service_interest: z.string().max(120).optional(),
  message: z.string().max(2000).optional(),
}).passthrough();

export const Route = createFileRoute("/api/public/v1/forms/$slug")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        },
      }),
      POST: async ({ request, params }) => {
        const cors = {
          "Access-Control-Allow-Origin": "*",
          "Content-Type": "application/json",
        };
        const { data: form } = await supabaseAdmin.from("lead_forms")
          .select("*").eq("slug", params.slug).eq("is_active", true).maybeSingle();
        if (!form) return new Response(JSON.stringify({ error: "form not found" }), { status: 404, headers: cors });

        const origin = request.headers.get("origin") ?? "";
        if (form.allowed_origins?.length && !form.allowed_origins.some((o: string) => origin.startsWith(o))) {
          return new Response(JSON.stringify({ error: "origin not allowed" }), { status: 403, headers: cors });
        }

        let raw: any;
        try { raw = await request.json(); } catch { return new Response(JSON.stringify({ error: "bad json" }), { status: 400, headers: cors }); }

        // Honeypot — silently accept but drop
        if (raw[form.honeypot_field]) {
          return new Response(JSON.stringify({ ok: true }), { headers: cors });
        }

        const parsed = Body.safeParse(raw);
        if (!parsed.success) {
          return new Response(JSON.stringify({ error: "invalid", issues: parsed.error.issues }), { status: 400, headers: cors });
        }
        const d = parsed.data;

        const { error: insErr } = await supabaseAdmin.from("contacts").upsert({
          owner_id: form.owner_id,
          phone: d.phone,
          name: d.name ?? null,
          email: d.email ?? null,
          service_interest: d.service_interest ?? null,
          notes: d.message ?? null,
          lead_source: `form:${form.slug}`,
          lead_source_at: new Date().toISOString(),
          campaign_name: d.company ?? null,
          channel: "form",
          lead_stage: "new",
        }, { onConflict: "owner_id,phone" as any });

        if (insErr) {
          return new Response(JSON.stringify({ error: insErr.message }), { status: 500, headers: cors });
        }

        await supabaseAdmin.from("lead_forms")
          .update({ submission_count: (form.submission_count ?? 0) + 1 })
          .eq("id", form.id);

        return new Response(JSON.stringify({ ok: true, redirect: form.redirect_url ?? null }), { headers: cors });
      },
    },
  },
});
