// Multi-channel outbound router with priority-ordered failover.
// Channels: meta_whatsapp → twilio_whatsapp → twilio_sms → email
//
// Each owner configures their own priority and auto-failover flag in
// whatsapp_settings. Every attempt (success, failure, skip) is recorded in
// public.delivery_logs so the UI can surface a delivery audit trail.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendOwnerEmail } from "@/lib/email-sender.server";
import { sendOwnerSms } from "@/lib/sms-sender.server";

export type CommsChannel =
  | "meta_whatsapp"
  | "twilio_whatsapp"
  | "twilio_sms"
  | "email";

export interface SendOwnerMessageArgs {
  ownerId: string;
  to: { phone?: string | null; email?: string | null };
  subject?: string;
  body: string;
  html?: string;
  contactId?: string | null;
  channels?: CommsChannel[]; // override owner priority
}

export interface SendOwnerMessageResult {
  ok: boolean;
  channel?: CommsChannel;
  attempts: Array<{
    channel: CommsChannel;
    attempt: number;
    status: "sent" | "failed" | "skipped";
    error?: string;
  }>;
  error?: string;
}

const DEFAULT_PRIORITY: CommsChannel[] = [
  "meta_whatsapp",
  "twilio_whatsapp",
  "twilio_sms",
  "email",
];

async function log(row: {
  ownerId: string;
  contactId?: string | null;
  to: string;
  channel: CommsChannel;
  attempt: number;
  status: "sent" | "failed" | "skipped";
  providerMessageId?: string | null;
  error?: string | null;
  body: string;
}) {
  try {
    await supabaseAdmin.from("delivery_logs").insert({
      owner_id: row.ownerId,
      contact_id: row.contactId ?? null,
      to_address: row.to,
      channel: row.channel,
      attempt: row.attempt,
      status: row.status,
      provider_message_id: row.providerMessageId ?? null,
      error: row.error ?? null,
      body_preview: row.body.slice(0, 160),
    });
  } catch {
    // Never fail the send because logging failed.
  }
}

async function sendMetaWhatsApp(
  cfg: any,
  toPhone: string,
  body: string,
): Promise<{ ok: true; id?: string }> {
  if (!cfg.meta_access_token || !cfg.meta_phone_number_id) {
    throw new Error("Meta WhatsApp not configured");
  }
  const to = toPhone.replace(/^whatsapp:/, "").replace(/^\+/, "");
  const r = await fetch(
    `https://graph.facebook.com/v20.0/${cfg.meta_phone_number_id}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.meta_access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "text",
        text: { body },
      }),
    },
  );
  if (!r.ok) throw new Error(`Meta ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j: any = await r.json().catch(() => ({}));
  return { ok: true, id: j?.messages?.[0]?.id };
}

async function sendTwilioWhatsApp(
  cfg: any,
  toPhone: string,
  body: string,
): Promise<{ ok: true; id?: string }> {
  if (
    !cfg.twilio_wa_account_sid ||
    !cfg.twilio_wa_auth_token ||
    !cfg.twilio_wa_phone_number
  ) {
    throw new Error("Twilio WhatsApp not configured");
  }
  const to = toPhone.replace(/^whatsapp:/, "").replace(/^\+/, "");
  const from = cfg.twilio_wa_phone_number.replace(/^whatsapp:/, "");
  const params = new URLSearchParams({
    From: `whatsapp:${from.startsWith("+") ? from : `+${from}`}`,
    To: `whatsapp:+${to}`,
    Body: body.slice(0, 1600),
  });
  const r = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${cfg.twilio_wa_account_sid}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${cfg.twilio_wa_account_sid}:${cfg.twilio_wa_auth_token}`)}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    },
  );
  if (!r.ok) throw new Error(`Twilio WA ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j: any = await r.json().catch(() => ({}));
  return { ok: true, id: j?.sid };
}

async function attempt(
  channel: CommsChannel,
  args: SendOwnerMessageArgs,
  settings: any,
): Promise<{ ok: true; id?: string | null } | { ok: false; error: string }> {
  try {
    if (channel === "meta_whatsapp") {
      if (!args.to.phone) return { ok: false, error: "no phone" };
      const r = await sendMetaWhatsApp(settings, args.to.phone, args.body);
      return { ok: true, id: r.id };
    }
    if (channel === "twilio_whatsapp") {
      if (!args.to.phone) return { ok: false, error: "no phone" };
      const r = await sendTwilioWhatsApp(settings, args.to.phone, args.body);
      return { ok: true, id: r.id };
    }
    if (channel === "twilio_sms") {
      if (!args.to.phone) return { ok: false, error: "no phone" };
      if (settings?.sms_enabled === false) return { ok: false, error: "sms disabled" };
      const r = await sendOwnerSms(args.ownerId, args.to.phone, args.body);
      return { ok: true, id: r.sid ?? null };
    }
    if (channel === "email") {
      if (!args.to.email) return { ok: false, error: "no email" };
      const r = await sendOwnerEmail(
        args.ownerId,
        args.to.email,
        args.subject ?? "Notification",
        { text: args.body, html: args.html },
        { contactId: args.contactId ?? null },
      );
      if ((r as any).skipped) return { ok: false, error: (r as any).reason ?? "email skipped" };
      return { ok: true, id: (r as any).messageRef ?? null };
    }
    return { ok: false, error: "unknown channel" };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? String(e) };
  }
}

/**
 * Send a message across the workspace's configured channels with priority-
 * ordered failover. SMS and Email skip silently if not configured.
 */
export async function sendOwnerMessageRouted(
  args: SendOwnerMessageArgs,
): Promise<SendOwnerMessageResult> {
  const { data: settings } = await supabaseAdmin
    .from("whatsapp_settings")
    .select("*")
    .eq("owner_id", args.ownerId)
    .maybeSingle();

  if (!settings) {
    return { ok: false, attempts: [], error: "Workspace has no comms settings" };
  }

  const priority: CommsChannel[] =
    (args.channels && args.channels.length > 0
      ? args.channels
      : ((settings as any).channel_priority as CommsChannel[])) ?? DEFAULT_PRIORITY;
  const autoFailover = (settings as any).auto_failover !== false;
  const maxAttempts = Math.max(1, Math.min(5, (settings as any).max_retry_attempts ?? 2));

  const attempts: SendOwnerMessageResult["attempts"] = [];
  const toAddr = args.to.phone ?? args.to.email ?? "";

  for (const channel of priority) {
    for (let n = 1; n <= maxAttempts; n++) {
      const r = await attempt(channel, args, settings);
      if (r.ok) {
        attempts.push({ channel, attempt: n, status: "sent" });
        await log({
          ownerId: args.ownerId,
          contactId: args.contactId,
          to: toAddr,
          channel,
          attempt: n,
          status: "sent",
          providerMessageId: r.id ?? null,
          body: args.body,
        });
        return { ok: true, channel, attempts };
      }
      const isSkip = /no phone|no email|disabled|not configured|skipped/i.test(r.error);
      attempts.push({
        channel,
        attempt: n,
        status: isSkip ? "skipped" : "failed",
        error: r.error,
      });
      await log({
        ownerId: args.ownerId,
        contactId: args.contactId,
        to: toAddr,
        channel,
        attempt: n,
        status: isSkip ? "skipped" : "failed",
        error: r.error,
        body: args.body,
      });
      if (isSkip) break; // try next channel immediately
      if (n >= maxAttempts) break;
      await new Promise((res) => setTimeout(res, 300 * n));
    }
    if (!autoFailover) break;
  }

  return {
    ok: false,
    attempts,
    error: attempts.length ? attempts[attempts.length - 1].error : "no channel attempted",
  };
}
