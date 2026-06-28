// Monitoring & alerts for the dashboard: delivery failures (SMS/Email/WhatsApp)
// and missed automated follow-ups (contacts.next_followup_at in the past).
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getMonitoringAlerts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const missedThreshold = new Date(Date.now() - 30 * 60 * 1000).toISOString();

    const [failuresRes, missedRes, countsRes] = await Promise.all([
      supabase
        .from("delivery_logs")
        .select("id, channel, to_address, error, created_at, contact_id, body_preview")
        .eq("owner_id", userId)
        .eq("status", "failed")
        .gte("created_at", since24h)
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("contacts")
        .select("id, name, phone, email, followup_stage, next_followup_at")
        .eq("owner_id", userId)
        .lte("next_followup_at", missedThreshold)
        .in("followup_stage", ["1h", "24h", "72h", "7d"])
        .order("next_followup_at", { ascending: true })
        .limit(20),
      supabase
        .from("delivery_logs")
        .select("channel", { count: "exact", head: false })
        .eq("owner_id", userId)
        .eq("status", "failed")
        .gte("created_at", since24h),
    ]);

    const failures = failuresRes.data ?? [];
    const missed = missedRes.data ?? [];
    const byChannel: Record<string, number> = {};
    for (const r of (countsRes.data ?? []) as any[]) {
      const ch = r.channel ?? "unknown";
      byChannel[ch] = (byChannel[ch] ?? 0) + 1;
    }

    return {
      failures,
      missed,
      counts: {
        failures24h: failures.length,
        missedFollowups: missed.length,
        byChannel,
      },
    };
  });
