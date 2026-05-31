import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { getAnalytics } from "@/lib/analytics.functions";
import { getCrmAnalytics } from "@/lib/crm.functions";
import { LineChart, Line, ResponsiveContainer, XAxis, YAxis, CartesianGrid, Tooltip, Legend, BarChart, Bar } from "recharts";
import { MessageSquare, Bot, Users, CheckCircle2, Activity, DollarSign, Clock, Calendar, AlertCircle, TrendingUp } from "lucide-react";

const opts = queryOptions({ queryKey: ["analytics"], queryFn: () => getAnalytics() });
const crmOpts = queryOptions({ queryKey: ["crm-analytics"], queryFn: () => getCrmAnalytics() });

export const Route = createFileRoute("/_authenticated/analytics")({
  head: () => ({ meta: [{ title: "Analytics — Inboxly" }] }),
  loader: ({ context }) => Promise.all([
    context.queryClient.ensureQueryData(opts),
    context.queryClient.ensureQueryData(crmOpts),
  ]),
  component: AnalyticsPage,
});

function fmtDur(sec: number) {
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.round(sec / 60)}m`;
  return `${(sec / 3600).toFixed(1)}h`;
}

function AnalyticsPage() {
  const { data } = useSuspenseQuery(opts);
  const { data: crm } = useSuspenseQuery(crmOpts);
  const t = data.totals;

  const stats = [
    { i: MessageSquare, l: "Conversations", v: t.conversations },
    { i: Activity, l: "Messages", v: t.messages },
    { i: Bot, l: "Agent replies", v: t.aiReplies },
    { i: Users, l: "Leads", v: t.leads },
    { i: CheckCircle2, l: "Qualified", v: t.qualified },
  ];

  const crmStats = [
    { i: TrendingUp, l: "Response rate", v: `${crm.responseRate}%`, sub: `avg ${fmtDur(crm.avgResponseSec)}` },
    { i: DollarSign, l: "Pipeline value", v: `$${crm.pipelineValue.toLocaleString()}`, sub: `Won $${crm.wonValue.toLocaleString()}` },
    { i: Calendar, l: "Meetings booked", v: crm.meetingsBooked, sub: "last 30 days" },
    { i: AlertCircle, l: "Overdue follow-ups", v: crm.overdue, sub: `${crm.upcoming} upcoming` },
    { i: Clock, l: "Conversion rate", v: `${crm.conversionRate}%`, sub: `${crm.totalLeads} total leads` },
  ];

  const funnelData = Object.entries(crm.funnel).map(([stage, count]) => ({ stage, count }));

  return (
    <div className="h-full overflow-auto p-6">
      <h1 className="font-display text-2xl font-semibold">Analytics</h1>
      <p className="text-sm text-muted-foreground">Last 14–30 days overview</p>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {stats.map((s) => (
          <div key={s.l} className="rounded-xl border border-border bg-card p-5 shadow-soft">
            <s.i className="h-4 w-4 text-primary" />
            <div className="mt-2 text-2xl font-semibold">{s.v}</div>
            <div className="text-xs text-muted-foreground">{s.l}</div>
          </div>
        ))}
      </div>

      <h2 className="mt-8 font-display text-lg font-semibold">CRM performance</h2>
      <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {crmStats.map((s) => (
          <div key={s.l} className="rounded-xl border border-border bg-card p-5 shadow-soft">
            <s.i className="h-4 w-4 text-primary" />
            <div className="mt-2 text-2xl font-semibold">{s.v}</div>
            <div className="text-xs text-muted-foreground">{s.l}</div>
            {s.sub && <div className="mt-1 text-[11px] text-muted-foreground/70">{s.sub}</div>}
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-6 shadow-soft">
          <h2 className="font-display text-lg font-semibold">Message volume</h2>
          <div className="mt-4 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.series}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis dataKey="date" stroke="var(--color-muted-foreground)" fontSize={12} />
                <YAxis stroke="var(--color-muted-foreground)" fontSize={12} />
                <Tooltip contentStyle={{ background: "var(--color-card)", border: "1px solid var(--color-border)", borderRadius: 8, fontSize: 12 }} />
                <Legend />
                <Line type="monotone" dataKey="inbound" stroke="var(--color-chart-2)" strokeWidth={2} dot={false} name="Inbound" />
                <Line type="monotone" dataKey="ai" stroke="var(--color-primary)" strokeWidth={2} dot={false} name="Agent replies" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-6 shadow-soft">
          <h2 className="font-display text-lg font-semibold">Sales funnel</h2>
          <div className="mt-4 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={funnelData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis dataKey="stage" stroke="var(--color-muted-foreground)" fontSize={12} />
                <YAxis stroke="var(--color-muted-foreground)" fontSize={12} />
                <Tooltip contentStyle={{ background: "var(--color-card)", border: "1px solid var(--color-border)", borderRadius: 8, fontSize: 12 }} />
                <Bar dataKey="count" fill="var(--color-primary)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
