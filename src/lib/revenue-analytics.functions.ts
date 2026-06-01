// Revenue metrics for the analytics dashboard.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getRevenueMetrics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context;
    const since = new Date(Date.now() - 90 * 86400_000).toISOString();

    const { data: invoices } = await supabase
      .from("invoices")
      .select("amount_cents, currency, status, paid_at, created_at")
      .gte("created_at", since);

    const list = invoices ?? [];
    const collected = list.filter((i) => i.status === "paid").reduce((s, i) => s + (i.amount_cents ?? 0), 0);
    const outstanding = list.filter((i) => i.status === "sent").reduce((s, i) => s + (i.amount_cents ?? 0), 0);
    const overdue = list.filter((i) => i.status === "sent").length;

    // 12-week revenue series
    const weeks: { week: string; collected: number }[] = [];
    const now = new Date();
    for (let w = 11; w >= 0; w--) {
      const end = new Date(now);
      end.setDate(now.getDate() - w * 7);
      const start = new Date(end);
      start.setDate(end.getDate() - 7);
      const sum = list
        .filter((i) => i.status === "paid" && i.paid_at && new Date(i.paid_at) >= start && new Date(i.paid_at) < end)
        .reduce((s, i) => s + (i.amount_cents ?? 0), 0);
      weeks.push({ week: end.toISOString().slice(5, 10), collected: sum / 100 });
    }

    const primaryCurrency = list[0]?.currency ?? "USD";
    return {
      collected_cents: collected,
      outstanding_cents: outstanding,
      overdue_count: overdue,
      invoice_count: list.length,
      currency: primaryCurrency,
      weekly: weeks,
    };
  });
