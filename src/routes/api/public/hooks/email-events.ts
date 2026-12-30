// Generic SMTP/ESP postback receiver. Accepts JSON of the shape
// { owner_id, message_ref, event, url?, metadata? } and writes to email_events.
// Requires an HMAC signature using the EMAIL_EVENTS_SECRET env var.
import { createFileRoute } from "@tanstack/react-router";
import { createHmac, timingSafeEqual } from "crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const ALLOWED = new Set(["sent", "delivered", "open", "click", "bounce", "complaint"]);

export const Route = createFileRoute("/api/public/hooks/email-events")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const body = await request.text();
        const secret = process.env.EMAIL_EVENTS_SECRET;
        if (!secret) return new Response("email-events not configured", { status: 503 });
        {
          const sig = request.headers.get("x-signature") || "";
          const expected = createHmac("sha256", secret).update(body).digest("hex");
          if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
            return new Response("Invalid signature", { status: 401 });
          }
        }
        let payload: any;
        try { payload = JSON.parse(body); } catch { return new Response("bad json", { status: 400 }); }
        const items = Array.isArray(payload) ? payload : [payload];
        let inserted = 0;
        for (const it of items) {
          if (!it?.owner_id || !it?.message_ref || !ALLOWED.has(it?.event)) continue;
          await supabaseAdmin.from("email_events").insert({
            owner_id: it.owner_id,
            contact_id: it.contact_id ?? null,
            message_ref: it.message_ref,
            event: it.event,
            url: it.url ?? null,
            metadata: it.metadata ?? {},
          });
          inserted++;
        }
        return Response.json({ ok: true, inserted });
      },
      GET: async () => new Response("email-events live", { status: 200 }),
    },
  },
});
