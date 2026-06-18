// Calendly webhook receiver. Verifies signature, processes invitee.created
// and invitee.canceled events, creates/cancels appointments, links to leads.
//
// Setup: subscription must be created with the same CALENDLY_WEBHOOK_SIGNING_KEY
// that is set as an env secret. Use src/lib/calendly.functions.ts to create
// the subscription pointing at this URL.
import { createFileRoute } from "@tanstack/react-router";
import { createHmac, timingSafeEqual } from "crypto";

function verify(rawBody: string, signatureHeader: string | null, secret: string): boolean {
  if (!signatureHeader) return false;
  // Format: t=<ts>,v1=<sig>
  const parts = Object.fromEntries(
    signatureHeader.split(",").map((p) => p.trim().split("=") as [string, string])
  );
  const t = parts["t"];
  const v1 = parts["v1"];
  if (!t || !v1) return false;
  const payload = `${t}.${rawBody}`;
  const expected = createHmac("sha256", secret).update(payload).digest("hex");
  try {
    const a = Buffer.from(v1);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  } catch { return false; }
}

export const Route = createFileRoute("/api/public/webhooks/calendly")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rawBody = await request.text();
        const sig = request.headers.get("calendly-webhook-signature");
        const url = new URL(request.url);
        const ownerId = url.searchParams.get("owner");
        if (!ownerId) return new Response("owner missing", { status: 400 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        // Per-user signing key from integrations table
        const { data: integ } = await supabaseAdmin.from("integrations")
          .select("config").eq("owner_id", ownerId).eq("provider", "calendly").maybeSingle();
        const secret = (integ?.config as any)?.webhook_signing_key || "";
        if (!secret || !verify(rawBody, sig, secret)) {
          return new Response("invalid signature", { status: 401 });
        }
        const evt = JSON.parse(rawBody);
        const eventType: string = evt.event;
        const payload = evt.payload || {};
        const email: string | undefined = payload.email || payload.invitee?.email;
        const name: string | undefined = payload.name || payload.invitee?.name;
        const scheduledAt: string | undefined = payload.scheduled_event?.start_time || payload.event?.start_time;
        const endAt: string | undefined = payload.scheduled_event?.end_time || payload.event?.end_time;
        const calendlyUri: string | undefined = payload.uri || payload.scheduled_event?.uri;

        // find/create contact by email
        let contactId: string | null = null;
        if (email) {
          const { data: existing } = await supabaseAdmin
            .from("contacts").select("id").eq("owner_id", ownerId).eq("email", email).maybeSingle();
          if (existing) {
            contactId = existing.id;
            await supabaseAdmin.from("contacts").update({
              collected_data: { full_name: name, email },
            } as any).eq("id", contactId);
          } else {
            const { data: created } = await supabaseAdmin.from("contacts").insert({
              owner_id: ownerId, email, name: name || email, source: "calendly",
              lead_stage: "qualified",
              collected_data: { full_name: name, email },
            } as any).select("id").maybeSingle();
            contactId = created?.id ?? null;
          }
        }

        if (eventType === "invitee.created") {
          await supabaseAdmin.from("appointments").insert({
            owner_id: ownerId,
            contact_id: contactId,
            scheduled_at: scheduledAt,
            source: "calendly",
            external_event_id: calendlyUri,
            external_url: calendlyUri,
            status: "scheduled",
            customer_email: email,
            customer_name: name,
            title: payload.scheduled_event?.name || "Calendly Booking",
            metadata: { calendly: payload, ends_at: endAt },
          } as any);
        } else if (eventType === "invitee.canceled" && calendlyUri) {
          await supabaseAdmin.from("appointments").update({ status: "canceled" } as any)
            .eq("owner_id", ownerId).eq("external_event_id", calendlyUri);
        }
        return Response.json({ ok: true });
      },
    },
  },
});
