// Server-side helper: send an outbound WhatsApp message using the workspace's
// active provider (Twilio or Meta). Used by automations like appointment
// confirmations and follow-up sequences.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export async function sendOwnerWhatsApp(ownerId: string, toPhone: string, body: string) {
  const { data: s } = await supabaseAdmin
    .from("whatsapp_settings").select("*").eq("owner_id", ownerId).maybeSingle();
  if (!s) throw new Error("WhatsApp settings not configured");

  const to = toPhone.replace(/^whatsapp:/, "").replace(/^\+/, "");
  if (s.provider === "twilio") {
    const sid = s.twilio_wa_account_sid || s.twilio_account_sid;
    const token = s.twilio_wa_auth_token || s.twilio_auth_token;
    const fromNumber = s.twilio_wa_phone_number || s.twilio_phone_number;
    if (!sid || !token || !fromNumber)
      throw new Error("Twilio WhatsApp not configured");
    const params = new URLSearchParams({
      From: fromNumber.startsWith("whatsapp:") ? fromNumber : `whatsapp:${fromNumber}`,
      To: `whatsapp:+${to}`,
      Body: body,
    });
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${sid}:${token}`)}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    });
    if (!r.ok) throw new Error(`Twilio ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return { ok: true };
  }

  if (!s.meta_access_token || !s.meta_phone_number_id) throw new Error("Meta WhatsApp not configured");
  const r = await fetch(`https://graph.facebook.com/v20.0/${s.meta_phone_number_id}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${s.meta_access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body } }),
  });
  if (!r.ok) throw new Error(`Meta ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return { ok: true };
}
