import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Compute response-time metrics across conversations in a date range.
 * For each conversation we find the first inbound message and the first
 * outbound message that comes AFTER it -> first response time.
 * Average reply time = mean of all (outbound after inbound) gaps.
 */
export const getResponseMetrics = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    days: z.number().int().min(1).max(90).default(14),
    slaMinutes: z.number().int().min(1).max(24 * 60).default(60),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const since = new Date(Date.now() - data.days * 86400_000).toISOString();

    const { data: convos, error: ce } = await supabase
      .from("conversations")
      .select("id, contact_id, channel, created_at")
      .gte("created_at", since)
      .limit(2000);
    if (ce) throw new Error(ce.message);

    if (!convos || convos.length === 0) {
      return { firstResponseAvgMin: 0, replyAvgMin: 0, breachedPct: 0, totalConvos: 0, respondedConvos: 0, waitingNow: 0, byChannel: {} };
    }

    const ids = convos.map((c: any) => c.id);
    const { data: msgs, error: me } = await supabase
      .from("messages")
      .select("conversation_id, direction, created_at, sender")
      .in("conversation_id", ids)
      .order("created_at", { ascending: true });
    if (me) throw new Error(me.message);

    const byConv = new Map<string, any[]>();
    for (const m of msgs ?? []) {
      const arr = byConv.get(m.conversation_id) ?? [];
      arr.push(m);
      byConv.set(m.conversation_id, arr);
    }

    const firstResponseGaps: number[] = [];
    const replyGaps: number[] = [];
    let breached = 0;
    let firstResponseCount = 0;
    let waitingNow = 0;
    const byChannel: Record<string, { count: number; avgFirstMin: number; total: number }> = {};

    const now = Date.now();
    for (const c of convos as any[]) {
      const arr = byConv.get(c.id) ?? [];
      if (arr.length === 0) continue;

      const firstInbound = arr.find((m) => m.direction === "inbound");
      if (!firstInbound) continue;

      const firstOutboundAfter = arr.find((m) =>
        m.direction === "outbound" && new Date(m.created_at) > new Date(firstInbound.created_at)
      );

      const channel = c.channel || "whatsapp";
      const ch = byChannel[channel] ?? { count: 0, avgFirstMin: 0, total: 0 };
      ch.count += 1;

      if (firstOutboundAfter) {
        const gap = (new Date(firstOutboundAfter.created_at).getTime() - new Date(firstInbound.created_at).getTime()) / 60000;
        firstResponseGaps.push(gap);
        firstResponseCount += 1;
        ch.total += gap;
        if (gap > data.slaMinutes) breached += 1;
      } else {
        // still waiting
        const gap = (now - new Date(firstInbound.created_at).getTime()) / 60000;
        if (gap > data.slaMinutes) breached += 1;
        waitingNow += 1;
      }

      // compute reply gaps for subsequent inbound→outbound pairs
      for (let i = 0; i < arr.length - 1; i++) {
        if (arr[i].direction === "inbound" && arr[i + 1].direction === "outbound") {
          replyGaps.push((new Date(arr[i + 1].created_at).getTime() - new Date(arr[i].created_at).getTime()) / 60000);
        }
      }

      ch.avgFirstMin = ch.count > 0 ? ch.total / ch.count : 0;
      byChannel[channel] = ch;
    }

    const avg = (xs: number[]) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
    const total = convos.length;

    return {
      firstResponseAvgMin: Math.round(avg(firstResponseGaps)),
      replyAvgMin: Math.round(avg(replyGaps)),
      breachedPct: total ? Math.round((breached / total) * 100) : 0,
      totalConvos: total,
      respondedConvos: firstResponseCount,
      waitingNow,
      byChannel,
    };
  });

/** Per-conversation wait time for inbox badges */
export const getWaitingConversations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context;
    const { data: convos } = await supabase
      .from("conversations")
      .select("id, last_message_at, last_message_preview, contact_id, channel")
      .eq("status", "open")
      .order("last_message_at", { ascending: false })
      .limit(200);
    if (!convos) return { waiting: [] };

    const ids = convos.map((c: any) => c.id);
    if (!ids.length) return { waiting: [] };

    const { data: lastMsgs } = await supabase
      .from("messages")
      .select("conversation_id, direction, created_at")
      .in("conversation_id", ids)
      .order("created_at", { ascending: false })
      .limit(500);

    const lastByConv = new Map<string, any>();
    for (const m of lastMsgs ?? []) {
      if (!lastByConv.has(m.conversation_id)) lastByConv.set(m.conversation_id, m);
    }

    const now = Date.now();
    const waiting = convos
      .map((c: any) => {
        const last = lastByConv.get(c.id);
        if (!last || last.direction !== "inbound") return null;
        const waitMin = Math.round((now - new Date(last.created_at).getTime()) / 60000);
        return { conversationId: c.id, contactId: c.contact_id, channel: c.channel, waitMin };
      })
      .filter(Boolean);

    return { waiting };
  });
