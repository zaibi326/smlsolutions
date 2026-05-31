import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import crypto from "crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const schema = z.object({
  contact_id: z.string().uuid().optional(),
  phone: z.string().min(5).max(30).optional(),
  activity_type: z.string().min(1).max(60),
  description: z.string().max(500).optional(),
  metadata: z.record(z.string(), z.any()).optional(),
}).refine((d) => d.contact_id || d.phone, { message: "contact_id or phone required" });

async function authenticate(request: Request) {
  const key = request.headers.get("x-api-key");
  if (!key) return null;
  const hash = crypto.createHash("sha256").update(key).digest("hex");
  const { data } = await supabaseAdmin.from("api_keys").select("id, owner_id, is_active").eq("key_hash", hash).maybeSingle();
  if (!data || !data.is_active) return null;
  return data.owner_id as string;
}

function json(body: any, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  });
}

export const Route = createFileRoute("/api/public/v1/events")({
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
        const parsed = schema.safeParse(body);
        if (!parsed.success) return json({ error: "Validation failed", details: parsed.error.flatten() }, 400);

        let contactId = parsed.data.contact_id;
        if (!contactId && parsed.data.phone) {
          const { data } = await supabaseAdmin.from("contacts").select("id").eq("owner_id", ownerId).eq("phone", parsed.data.phone).maybeSingle();
          if (!data) return json({ error: "Contact not found" }, 404);
          contactId = data.id;
        }
        const { error } = await supabaseAdmin.from("lead_activities").insert({
          owner_id: ownerId,
          contact_id: contactId!,
          activity_type: parsed.data.activity_type,
          description: parsed.data.description ?? null,
          metadata: parsed.data.metadata ?? {},
        });
        if (error) return json({ error: error.message }, 500);
        return json({ ok: true });
      },
    },
  },
});
