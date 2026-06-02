// Server-side helper: send a plain SMS (non-WhatsApp) using the workspace's
// configured Twilio credentials. Mirrors sendOwnerWhatsApp() so reminders,
// appointment confirmations, and follow-ups can opt for SMS when WhatsApp
// is not available or appropriate.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export async function sendOwnerSms(
  ownerId: string,
  toPhone: string,
  body: string,
): Promise<{ ok: true; sid?: string }> {
  const { data: s } = await supabaseAdmin
    .from("whatsapp_settings")
    .select("twilio_account_sid, twilio_auth_token, twilio_phone_number")
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (!s?.twilio_account_sid || !s.twilio_auth_token || !s.twilio_phone_number) {
    throw new Error("Twilio SMS not configured");
  }

  // Strip any `whatsapp:` prefix and normalize to +E.164
  const to = toPhone.replace(/^whatsapp:/, "").trim();
  const toE164 = to.startsWith("+") ? to : `+${to.replace(/^\+/, "")}`;
  const from = s.twilio_phone_number.replace(/^whatsapp:/, "").trim();
  const fromE164 = from.startsWith("+") ? from : `+${from.replace(/^\+/, "")}`;

  const params = new URLSearchParams({
    From: fromE164,
    To: toE164,
    Body: body.slice(0, 1600),
  });

  const r = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${s.twilio_account_sid}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${s.twilio_account_sid}:${s.twilio_auth_token}`)}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    },
  );
  if (!r.ok) {
    const text = await r.text();
    await supabaseAdmin.from("provider_logs").insert({
      owner_id: ownerId,
      level: "error",
      source: "sms",
      message: `Twilio SMS failed (${r.status}): ${text.slice(0, 200)}`,
      metadata: { to: toE164 },
    });
    throw new Error(`Twilio SMS ${r.status}: ${text.slice(0, 200)}`);
  }
  const j: any = await r.json().catch(() => ({}));
  return { ok: true, sid: j.sid };
}

/**
 * Check whether the workspace has Twilio SMS credentials configured AND
 * enabled. SMS is OPTIONAL — workflows must continue working when this
 * returns false.
 */
export async function isSmsConfigured(ownerId: string): Promise<boolean> {
  const { data: s } = await supabaseAdmin
    .from("whatsapp_settings")
    .select("twilio_account_sid, twilio_auth_token_set, twilio_phone_number, sms_enabled")
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (!s) return false;
  if ((s as any).sms_enabled === false) return false;
  return Boolean(s.twilio_account_sid && (s as any).twilio_auth_token_set && s.twilio_phone_number);
}

/**
 * Try WhatsApp first; on failure, optionally fall back to SMS — but ONLY if
 * SMS credentials are configured AND enabled. SMS is never required.
 * Returns the channel that actually delivered.
 */
export async function sendOwnerMessage(
  ownerId: string,
  toPhone: string,
  body: string,
  opts?: { preferSms?: boolean },
): Promise<{ ok: true; channel: "whatsapp" | "sms" }> {
  const { sendOwnerWhatsApp } = await import("@/lib/whatsapp-sender.server");
  const smsAvailable = await isSmsConfigured(ownerId);

  if (opts?.preferSms && smsAvailable) {
    await sendOwnerSms(ownerId, toPhone, body);
    return { ok: true, channel: "sms" };
  }
  try {
    await sendOwnerWhatsApp(ownerId, toPhone, body);
    return { ok: true, channel: "whatsapp" };
  } catch (waErr) {
    if (smsAvailable) {
      await sendOwnerSms(ownerId, toPhone, body);
      return { ok: true, channel: "sms" };
    }
    throw waErr;
  }
}
