import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getAnalytics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();

    const [{ count: totalConvos }, { count: totalMessages }, { count: aiMessages }, { count: leads }, { count: qualified }, { data: recent }] = await Promise.all([
      supabase.from("conversations").select("*", { count: "exact", head: true }).eq("owner_id", userId),
      supabase.from("messages").select("*", { count: "exact", head: true }).eq("owner_id", userId),
      supabase.from("messages").select("*", { count: "exact", head: true }).eq("owner_id", userId).eq("sender", "ai"),
      supabase.from("contacts").select("*", { count: "exact", head: true }).eq("owner_id", userId),
      supabase.from("contacts").select("*", { count: "exact", head: true }).eq("owner_id", userId).eq("qualification", "qualified"),
      supabase.from("messages").select("created_at, sender").eq("owner_id", userId).gte("created_at", since).order("created_at"),
    ]);

    const days: Record<string, { in: number; ai: number }> = {};
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      days[d] = { in: 0, ai: 0 };
    }
    for (const m of recent ?? []) {
      const d = (m.created_at as string).slice(0, 10);
      if (days[d]) {
        if (m.sender === "ai") days[d].ai++;
        else if (m.sender === "contact") days[d].in++;
      }
    }
    const series = Object.entries(days).map(([date, v]) => ({ date: date.slice(5), inbound: v.in, ai: v.ai }));

    return {
      totals: {
        conversations: totalConvos ?? 0,
        messages: totalMessages ?? 0,
        aiReplies: aiMessages ?? 0,
        leads: leads ?? 0,
        qualified: qualified ?? 0,
      },
      series,
    };
  });

// Deep analytics: source performance, AI vs Human split, response speed by day
export const getDeepAnalytics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const since = new Date(Date.now() - 30 * 86400000).toISOString();

    const [contactsRes, msgsRes, convosRes] = await Promise.all([
      supabase.from("contacts").select("lead_source, lead_stage, deal_value, qualification, created_at, assigned_agent").eq("owner_id", userId),
      supabase.from("messages").select("sender, conversation_id, created_at").eq("owner_id", userId).gte("created_at", since).order("created_at"),
      supabase.from("conversations").select("mode").eq("owner_id", userId),
    ]);

    const contacts = contactsRes.data ?? [];
    const msgs = msgsRes.data ?? [];
    const convos = convosRes.data ?? [];

    // ---- Source performance
    const sources: Record<string, { leads: number; won: number; value: number }> = {};
    for (const c of contacts) {
      const src = (c.lead_source as string) || "Unknown";
      if (!sources[src]) sources[src] = { leads: 0, won: 0, value: 0 };
      sources[src].leads++;
      if (c.lead_stage === "won") {
        sources[src].won++;
        sources[src].value += Number(c.deal_value) || 0;
      }
    }
    const sourcePerformance = Object.entries(sources)
      .map(([source, v]) => ({ source, leads: v.leads, won: v.won, value: v.value, conversion: v.leads ? Math.round((v.won / v.leads) * 100) : 0 }))
      .sort((a, b) => b.leads - a.leads)
      .slice(0, 8);

    // ---- AI vs Human handled (by message count + conversation mode)
    let aiCount = 0, humanCount = 0, contactCount = 0;
    for (const m of msgs) {
      if (m.sender === "ai") aiCount++;
      else if (m.sender === "user") humanCount++;
      else if (m.sender === "contact") contactCount++;
    }
    const aiVsHuman = [
      { name: "AI Agent", value: aiCount, color: "var(--color-primary)" },
      { name: "Human", value: humanCount, color: "var(--color-chart-2)" },
    ];
    const modeBreakdown = {
      ai: convos.filter((c) => c.mode === "ai").length,
      manual: convos.filter((c) => c.mode === "manual").length,
    };

    // ---- Response speed by day (avg first-AI/user reply after each inbound, per day)
    const byDay: Record<string, { inbound: { cid: string; at: number }[]; outbound: { cid: string; at: number }[] }> = {};
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      byDay[d] = { inbound: [], outbound: [] };
    }
    for (const m of msgs) {
      const d = (m.created_at as string).slice(0, 10);
      if (!byDay[d]) continue;
      const at = new Date(m.created_at as string).getTime();
      if (m.sender === "contact") byDay[d].inbound.push({ cid: m.conversation_id as string, at });
      else byDay[d].outbound.push({ cid: m.conversation_id as string, at });
    }
    const responseSpeed = Object.entries(byDay).map(([date, v]) => {
      let totalDelay = 0, n = 0;
      for (const inb of v.inbound) {
        const reply = v.outbound.find((o) => o.cid === inb.cid && o.at >= inb.at);
        if (reply) { totalDelay += (reply.at - inb.at) / 1000; n++; }
      }
      return { date: date.slice(5), avgSec: n ? Math.round(totalDelay / n) : 0, replies: n };
    });

    // ---- Lead growth (cumulative)
    const leadsByDay: Record<string, number> = {};
    for (let i = 13; i >= 0; i--) {
      leadsByDay[new Date(Date.now() - i * 86400000).toISOString().slice(0, 10)] = 0;
    }
    for (const c of contacts) {
      const d = (c.created_at as string).slice(0, 10);
      if (leadsByDay[d] !== undefined) leadsByDay[d]++;
    }
    let cum = 0;
    const leadGrowth = Object.entries(leadsByDay).map(([date, n]) => {
      cum += n;
      return { date: date.slice(5), new: n, total: cum };
    });

    // ---- Qualification breakdown
    const qualMap: Record<string, number> = {};
    for (const c of contacts) {
      const k = (c.qualification as string) || "new";
      qualMap[k] = (qualMap[k] ?? 0) + 1;
    }
    const QUAL_COLOR: Record<string, string> = {
      hot: "#ef4444", qualified: "#f59e0b", warm: "#fb923c",
      new: "#94a3b8", not_interested: "#71717a",
    };
    const qualificationBreakdown = Object.entries(qualMap)
      .map(([name, value]) => ({ name, value, color: QUAL_COLOR[name] ?? "#64748b" }))
      .sort((a, b) => b.value - a.value);

    // ---- Agent performance (by assigned_agent)
    const agentMap: Record<string, { leads: number; won: number; value: number }> = {};
    for (const c of contacts) {
      const a = (c.assigned_agent as string) || "unassigned";
      if (!agentMap[a]) agentMap[a] = { leads: 0, won: 0, value: 0 };
      agentMap[a].leads++;
      if (c.lead_stage === "won") {
        agentMap[a].won++;
        agentMap[a].value += Number(c.deal_value) || 0;
      }
    }
    const agentIds = Object.keys(agentMap).filter((k) => k !== "unassigned");
    const profilesRes = agentIds.length
      ? await supabase.from("profiles").select("id, display_name").in("id", agentIds)
      : { data: [] as any[] };
    const nameMap = new Map<string, string>((profilesRes.data ?? []).map((p: any) => [p.id, p.display_name || "Agent"]));
    const agentPerformance = Object.entries(agentMap)
      .map(([id, v]) => ({
        agent: id === "unassigned" ? "Unassigned" : (nameMap.get(id) ?? "Agent"),
        leads: v.leads,
        won: v.won,
        value: v.value,
        conversion: v.leads ? Math.round((v.won / v.leads) * 100) : 0,
      }))
      .sort((a, b) => b.leads - a.leads)
      .slice(0, 8);

    return { sourcePerformance, aiVsHuman, modeBreakdown, responseSpeed, leadGrowth, qualificationBreakdown, agentPerformance };
  });

// Email engagement (open/click) — pulled from email_events table.
export const getEmailEngagementMetrics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const since = new Date(Date.now() - 30 * 86400_000).toISOString();
    const { data } = await supabase
      .from("email_events" as any)
      .select("event")
      .eq("owner_id", userId)
      .gte("created_at", since);
    const counts: Record<string, number> = { sent: 0, delivered: 0, open: 0, click: 0, bounce: 0, complaint: 0 };
    for (const e of (data as any[]) ?? []) counts[e.event] = (counts[e.event] ?? 0) + 1;
    const openRate = counts.sent ? Math.round((counts.open / counts.sent) * 100) : 0;
    const clickRate = counts.sent ? Math.round((counts.click / counts.sent) * 100) : 0;
    return { counts, openRate, clickRate };
  });

// Follow-up funnel: how leads progress through automated nurture stages,
// plus the conversion rate at each step (reply / booked / won).
export const getFollowupFunnel = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const since = new Date(Date.now() - 30 * 86400_000).toISOString();

    const [contactsRes, apptsRes] = await Promise.all([
      supabase
        .from("contacts")
        .select("id, lead_stage, followup_stage, last_contacted_at, next_followup_at, created_at")
        .eq("owner_id", userId)
        .gte("created_at", since),
      supabase
        .from("appointments")
        .select("contact_id, status, created_at")
        .eq("owner_id", userId)
        .gte("created_at", since),
    ]);

    const contacts = contactsRes.data ?? [];
    const appts = apptsRes.data ?? [];
    const bookedIds = new Set(
      appts
        .filter((a) => ["scheduled", "confirmed", "completed"].includes(a.status as string))
        .map((a) => a.contact_id),
    );

    // Funnel stages aligned with followup.server.ts (none → 24h → 72h → 7d)
    const STAGES = ["none", "first_followup", "second_followup", "third_followup", "done"] as const;
    const stageCounts: Record<string, number> = Object.fromEntries(STAGES.map((s) => [s, 0]));
    let totalReached = 0;
    let totalBooked = 0;
    let totalWon = 0;

    for (const c of contacts) {
      const stage = (c.followup_stage as string) || "none";
      if (stage in stageCounts) stageCounts[stage]++;
      if (stage !== "none") totalReached++;
      if (bookedIds.has(c.id)) totalBooked++;
      if (c.lead_stage === "won") totalWon++;
    }

    const funnel = [
      { stage: "New leads", count: contacts.length },
      { stage: "Nurture started", count: totalReached },
      { stage: "Reached step 2 (72h)", count: stageCounts["second_followup"] + stageCounts["third_followup"] + stageCounts["done"] },
      { stage: "Reached step 3 (7d)", count: stageCounts["third_followup"] + stageCounts["done"] },
      { stage: "Booked appointment", count: totalBooked },
      { stage: "Won", count: totalWon },
    ];

    const totals = contacts.length || 1;
    return {
      funnel: funnel.map((f) => ({ ...f, rate: Math.round((f.count / totals) * 100) })),
      stageCounts,
      replyRate: totalReached ? Math.round((totalBooked / totalReached) * 100) : 0,
      bookingRate: contacts.length ? Math.round((totalBooked / contacts.length) * 100) : 0,
      winRate: contacts.length ? Math.round((totalWon / contacts.length) * 100) : 0,
    };
  });
