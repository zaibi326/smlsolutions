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

    // Bucket by day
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
