import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { apiJson as json, apiPreflight, authenticateApiKey } from "@/lib/api-auth.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const schema = z.object({
  contact_id: z.string().uuid().optional(),
  phone: z.string().min(5).max(30).optional(),
  activity_type: z.string().min(1).max(60),
  description: z.string().max(500).optional(),
  metadata: z.record(z.string(), z.any()).optional(),
}).refine((d) => d.contact_id || d.phone, { message: "contact_id or phone required" });

export const Route = createFileRoute("/api/public/v1/events")({
  server: {
    handlers: {
      OPTIONS: async () => apiPreflight("POST"),
      POST: async ({ request }) => {
        const ownerId = await authenticateApiKey(request);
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
        const { data: own } = await supabaseAdmin.from("contacts").select("id").eq("id", contactId!).eq("owner_id", ownerId).maybeSingle();
        if (!own) return json({ error: "Contact not found" }, 404);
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
