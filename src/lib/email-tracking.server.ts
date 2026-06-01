// Email open / click tracking helpers.
// Stores events in `email_events`, and injects a 1x1 pixel + rewrites links
// to redirect through our /api/public/track/click endpoint.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export interface InjectArgs {
  ownerId: string;
  messageRef: string; // unique id we generate per send
  contactId?: string | null;
  baseUrl?: string;
}

function getBase(baseUrl?: string) {
  return (baseUrl || process.env.VITE_PUBLIC_BASE_URL || "https://whatspagent1.lovable.app").replace(/\/$/, "");
}

export function injectTrackingPixel(html: string, args: InjectArgs) {
  const base = getBase(args.baseUrl);
  const pixel = `<img src="${base}/api/public/track/open/${encodeURIComponent(args.messageRef)}.gif" width="1" height="1" alt="" style="display:none" />`;
  if (/<\/body>/i.test(html)) return html.replace(/<\/body>/i, `${pixel}</body>`);
  return html + pixel;
}

export function rewriteLinks(html: string, args: InjectArgs) {
  const base = getBase(args.baseUrl);
  return html.replace(/href="(https?:[^"]+)"/gi, (_m, url) => {
    const encoded = encodeURIComponent(url);
    return `href="${base}/api/public/track/click/${encodeURIComponent(args.messageRef)}?u=${encoded}"`;
  });
}

export async function recordEmailEvent(args: {
  ownerId: string;
  messageRef: string;
  contactId?: string | null;
  event: "sent" | "delivered" | "open" | "click" | "bounce" | "complaint";
  url?: string;
  metadata?: Record<string, unknown>;
}) {
  await supabaseAdmin.from("email_events").insert({
    owner_id: args.ownerId,
    contact_id: args.contactId ?? null,
    message_ref: args.messageRef,
    event: args.event,
    url: args.url ?? null,
    metadata: (args.metadata ?? {}) as any,
  });
}

export async function getEmailEngagement(ownerId: string, sinceIso?: string) {
  const since = sinceIso ?? new Date(Date.now() - 30 * 86400000).toISOString();
  const { data } = await supabaseAdmin
    .from("email_events")
    .select("event")
    .eq("owner_id", ownerId)
    .gte("created_at", since);
  const counts = { sent: 0, delivered: 0, open: 0, click: 0, bounce: 0, complaint: 0 } as Record<string, number>;
  for (const e of data ?? []) counts[e.event] = (counts[e.event] ?? 0) + 1;
  const openRate = counts.sent ? Math.round((counts.open / counts.sent) * 100) : 0;
  const clickRate = counts.sent ? Math.round((counts.click / counts.sent) * 100) : 0;
  return { counts, openRate, clickRate };
}
