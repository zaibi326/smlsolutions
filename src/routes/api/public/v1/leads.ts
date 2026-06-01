import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import crypto from "crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { runWorkflowsForEvent } from "@/lib/workflows.server";
import { emitEvent } from "@/lib/webhooks-out.server";
import { emitNotification } from "@/lib/notifications.server";


const leadSchema = z.object({
  phone: z.string().min(5).max(30),
  name: z.string().max(120).optional(),
  email: z.string().email().max(200).optional(),
  lead_source: z.string().max(80).optional(),
  campaign_name: z.string().max(120).optional(),
  service_interest: z.string().max(200).optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  notes: z.string().max(2000).optional(),
  lead_score: z.number().int().min(0).max(100).optional(),
});

async function authenticate(request: Request) {
  const key = request.headers.get("x-api-key");
  if (!key) return null;
  const hash = crypto.createHash("sha256").update(key).digest("hex");
  const { data } = await supabaseAdmin
    .from("api_keys")
    .select("id, owner_id, is_active")
    .eq("key_hash", hash)
    .maybeSingle();
  if (!data || !data.is_active) return null;
  await supabaseAdmin.from("api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  return data.owner_id as string;
}

function json(body: any, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  });
}

export const Route = createFileRoute("/api/public/v1/leads")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, X-API-Key",
        },
      }),
      POST: async ({ request }) => {
        const ownerId = await authenticate(request);
        if (!ownerId) return json({ error: "Invalid or missing API key" }, 401);

        let body: any;
        try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
        const parsed = leadSchema.safeParse(body);
        if (!parsed.success) return json({ error: "Validation failed", details: parsed.error.flatten() }, 400);

        // upsert by phone
        const existing = await supabaseAdmin.from("contacts")
          .select("id").eq("owner_id", ownerId).eq("phone", parsed.data.phone).maybeSingle();

        let contactId: string;
        const patch = {
          ...parsed.data,
          owner_id: ownerId,
          lead_source_at: parsed.data.lead_source ? new Date().toISOString() : undefined,
        };
        if (existing.data) {
          contactId = existing.data.id;
          await supabaseAdmin.from("contacts").update(patch).eq("id", contactId);
        } else {
          const { data: row, error } = await supabaseAdmin.from("contacts").insert(patch).select("id").single();
          if (error) return json({ error: error.message }, 500);
          contactId = row.id;
        }
        const { data: contact } = await supabaseAdmin.from("contacts").select("*").eq("id", contactId).maybeSingle();

        await runWorkflowsForEvent(ownerId, existing.data ? "lead_score_threshold" : "lead_created", { contactId, contact });
        await emitEvent(ownerId, "lead.created", { contact });
        if (!existing.data) {
          await emitNotification({
            ownerId, type: "new_lead",
            title: `New lead: ${(contact as any)?.name ?? (contact as any)?.phone ?? "Unknown"}`,
            body: (contact as any)?.lead_source ? `Source: ${(contact as any).lead_source}` : null,
            link: `/contacts?c=${contactId}`,
            metadata: { contact_id: contactId },
          });
        }


        return json({ ok: true, contact_id: contactId, created: !existing.data });
      },
    },
  },
});
