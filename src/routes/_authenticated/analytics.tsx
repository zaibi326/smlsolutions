import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { getAnalytics } from "@/lib/analytics.functions";
import { LineChart, Line, ResponsiveContainer, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from "recharts";
import { MessageSquare, Bot, Users, CheckCircle2, Activity } from "lucide-react";

const opts = queryOptions({ queryKey: ["analytics"], queryFn: () => getAnalytics() });

export const Route = createFileRoute("/_authenticated/analytics")({
  head: () => ({ meta: [{ title: "Analytics — Inboxly" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(opts),
  component: AnalyticsPage,
});

function AnalyticsPage() {
  const { data } = useSuspenseQuery(opts);
  const t = data.totals;
  const stats = [
    { i: MessageSquare, l: "Conversations", v: t.conversations },
    { i: Activity, l: "Total messages", v: t.messages },
    { i: Bot, l: "AI replies", v: t.aiReplies },
    { i: Users, l: "Leads", v: t.leads },
    { i: CheckCircle2, l: "Qualified", v: t.qualified },
  ];
  return (
    <div className="h-full overflow-auto p-6">
      <h1 className="font-display text-2xl font-semibold">Analytics</h1>
      <p className="text-sm text-muted-foreground">Last 14 days overview</p>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {stats.map((s) => (
          <div key={s.l} className="rounded-xl border border-border bg-card p-5 shadow-soft">
            <s.i className="h-4 w-4 text-primary" />
            <div className="mt-2 text-2xl font-semibold">{s.v}</div>
            <div className="text-xs text-muted-foreground">{s.l}</div>
          </div>
        ))}
      </div>

      <div className="mt-6 rounded-xl border border-border bg-card p-6 shadow-soft">
        <h2 className="font-display text-lg font-semibold">Message volume</h2>
        <div className="mt-4 h-80">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data.series}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
              <XAxis dataKey="date" stroke="var(--color-muted-foreground)" fontSize={12} />
              <YAxis stroke="var(--color-muted-foreground)" fontSize={12} />
              <Tooltip contentStyle={{ background: "var(--color-card)", border: "1px solid var(--color-border)", borderRadius: 8, fontSize: 12 }} />
              <Legend />
              <Line type="monotone" dataKey="inbound" stroke="var(--color-chart-2)" strokeWidth={2} dot={false} name="Inbound" />
              <Line type="monotone" dataKey="ai" stroke="var(--color-primary)" strokeWidth={2} dot={false} name="AI replies" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
