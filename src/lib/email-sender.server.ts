// Email sender powered by per-workspace SMTP integration stored in `integrations` table.
// Uses nodemailer (works in workerd with nodejs_compat — net module is supported).
import nodemailer from "nodemailer";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type SmtpConfig = Record<string, any>;

export interface EmailAttachment {
  filename: string;
  content: string;
  contentType?: string;
}

export interface SendEmailArgs {
  cfg: SmtpConfig;
  to: string;
  subject: string;
  text?: string;
  html?: string;
  attachments?: EmailAttachment[];
  icalEvent?: { method?: string; content: string };
}

function buildTransport(cfg: SmtpConfig) {
  const port = Number(cfg.smtp_port) || 587;
  const encryption = String(cfg.encryption || "tls").toLowerCase();
  const secure = encryption === "ssl" || port === 465;
  return nodemailer.createTransport({
    host: String(cfg.smtp_host),
    port,
    secure,
    auth: {
      user: String(cfg.smtp_username),
      pass: String(cfg.smtp_password),
    },
  });
}

export async function sendEmailWithIntegration(args: SendEmailArgs) {
  const { cfg, to, subject, text, html } = args;
  if (!cfg?.smtp_host || !cfg?.smtp_password) {
    throw new Error("SMTP integration not configured");
  }
  const transport = buildTransport(cfg);
  const fromName = cfg.sender_name ? String(cfg.sender_name) : "SML Solutions";
  const fromEmail = String(cfg.sender_email);
  const info = await transport.sendMail({
    from: `"${fromName}" <${fromEmail}>`,
    to,
    subject,
    text,
    html,
    attachments: args.attachments,
    icalEvent: args.icalEvent ? { method: args.icalEvent.method || "REQUEST", content: args.icalEvent.content } : undefined,
  } as any);
  return { messageId: info.messageId };
}

/**
 * High-level helper: looks up the active email_smtp integration for an owner
 * and sends the email. No-op (returns { skipped: true }) if the integration
 * is not connected, so the rest of the CRM keeps working.
 */
export async function sendOwnerEmail(
  ownerId: string,
  to: string,
  subject: string,
  body: { text?: string; html?: string; attachments?: EmailAttachment[]; icalEvent?: { method?: string; content: string } },
  opts?: { contactId?: string | null; track?: boolean },
) {
  const { data: row } = await supabaseAdmin
    .from("integrations")
    .select("config, is_connected, status")
    .eq("owner_id", ownerId)
    .eq("provider", "email_smtp")
    .maybeSingle();
  if (!row || !row.is_connected) return { skipped: true as const, reason: "not_connected" };

  // G3 — open/click tracking (best-effort; never break send if it fails)
  const wantsTrack = opts?.track !== false; // default on
  let html = body.html;
  let messageRef: string | null = null;
  if (wantsTrack && html) {
    try {
      const { injectTrackingPixel, rewriteLinks, recordEmailEvent } = await import("@/lib/email-tracking.server");
      messageRef = `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      html = injectTrackingPixel(rewriteLinks(html, { ownerId, messageRef, contactId: opts?.contactId ?? null }),
        { ownerId, messageRef, contactId: opts?.contactId ?? null });
      await recordEmailEvent({ ownerId, messageRef, contactId: opts?.contactId ?? null, event: "sent" });
    } catch (e) {
      console.warn("[email-sender] tracking inject skipped:", (e as Error).message);
    }
  }

  try {
    const res = await sendEmailWithIntegration({
      cfg: row.config as SmtpConfig,
      to,
      subject,
      text: body.text,
      html,
      attachments: body.attachments,
      icalEvent: body.icalEvent,
    });
    return { skipped: false as const, ...res, messageRef };
  } catch (e: any) {
    console.error("[email-sender] failed:", e?.message);
    return { skipped: true as const, reason: "send_failed", error: e?.message };
  }
}
