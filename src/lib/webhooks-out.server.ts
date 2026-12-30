// Outbound webhook dispatcher. Signs payloads with HMAC-SHA256 using the
// per-endpoint secret. Best-effort: failures are logged to webhook_deliveries
// but never block the calling code path.
import crypto from "crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type WebhookEvent =
  | "lead.created"
  | "lead.qualified"
  | "lead.stage_changed"
  | "lead.won"
  | "invoice.sent"
  | "invoice.paid"
  | "appointment.booked"
  | "message.received";

function sign(secret: string, body: string) {
  return crypto.createHmac("sha256", secret).update(body).digest("hex");
}

export async function emitEvent(
  ownerId: string,
  event: WebhookEvent,
  payload: Record<string, any>,
) {
  try {
    const { data: endpoints } = await supabaseAdmin
      .from("webhook_endpoints")
      .select("id, url, secret, events")
      .eq("owner_id", ownerId)
      .eq("is_active", true);

    if (!endpoints?.length) return { dispatched: 0 };

    const body = JSON.stringify({ event, data: payload, ts: Date.now() });
    let dispatched = 0;

    await Promise.all(
      endpoints
        .filter((e) => !e.events?.length || (e.events as string[]).includes(event))
        .map(async (e) => {
          const signature = sign(e.secret, body);
          let status = "success", responseCode: number | null = null, responseBody: string | null = null;
          try {
            const res = await fetch(e.url, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-Lovable-Event": event,
                "X-Lovable-Signature": signature,
              },
              body,
              signal: AbortSignal.timeout(8000),
            });
            responseCode = res.status;
            responseBody = (await res.text()).slice(0, 1000);
            if (!res.ok) status = "failed";
          } catch (err: any) {
            status = "failed";
            responseBody = String(err?.message ?? err).slice(0, 1000);
          }
          dispatched++;
          await supabaseAdmin.from("webhook_deliveries").insert({
            endpoint_id: e.id,
            owner_id: ownerId,
            event,
            payload,
            status,
            response_code: responseCode,
            response_body: responseBody,
            attempts: 1,
            last_attempt_at: new Date().toISOString(),
          });
        }),
    );

    return { dispatched };
  } catch (err: any) {
    console.error("[webhooks-out] emitEvent failed:", err?.message);
    return { dispatched: 0, error: err?.message };
  }
}
