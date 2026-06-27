import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getAnalytics, getDeepAnalytics, getEmailEngagementMetrics } from "@/lib/analytics.functions";
import { getCrmAnalytics } from "@/lib/crm.functions";
import { getRevenueMetrics } from "@/lib/revenue-analytics.functions";
import {
  LineChart, Line, ResponsiveContainer, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  BarChart, Bar, PieChart, Pie, Cell, AreaChart, Area,
} from "recharts";
import { MessageSquare, Bot, Users, CheckCircle2, Activity, DollarSign, Clock, Calendar, AlertCircle, TrendingUp, Zap, User, Receipt } from "lucide-react";

const opts = queryOptions({ queryKey: ["analytics"], queryFn: () => getAnalytics() });
const crmOpts = queryOptions({ queryKey: ["crm-analytics"], queryFn: () => getCrmAnalytics() });
const deepOpts = queryOptions({ queryKey: ["deep-analytics"], queryFn: () => getDeepAnalytics() });

export const Route = createFileRoute("/_authenticated/analytics")({
  head: () => ({ meta: [{ title: "Analytics — SML Solutions" }] }),
  loader: ({ context }) => Promise.all([
    context.queryClient.ensureQueryData(opts),
    context.queryClient.ensureQueryData(crmOpts),
    context.queryClient.ensureQueryData(deepOpts),
  ]),
  component: AnalyticsPage,
});

function fmtDur(sec: number) {
  if (!sec) return "—";
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.round(sec / 60)}m`;
  return `${(sec / 3600).toFixed(1)}h`;
}

const tooltipStyle = { background: "var(--color-card)", border: "1px solid var(--color-border)", borderRadius: 8, fontSize: 12 };

function AnalyticsPage() {
  const { data } = useSuspenseQuery(opts);
  const { data: crm } = useSuspenseQuery(crmOpts);
  const { data: deep } = useSuspenseQuery(deepOpts);
  const revFn = useServerFn(getRevenueMetrics);
  const { data: revenue } = useQuery({ queryKey: ["revenue"], queryFn: () => revFn() });
  const emailFn = useServerFn(getEmailEngagementMetrics);
  const { data: emailEng } = useQuery({ queryKey: ["email-engagement"], queryFn: () => emailFn() });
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
  const totalHandled = deep.aiVsHuman.reduce((s, x) => s + x.value, 0);
  const aiPct = totalHandled ? Math.round((deep.aiVsHuman[0].value / totalHandled) * 100) : 0;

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

      {emailEng && emailEng.counts.sent > 0 && (
        <>
          <h2 className="mt-8 font-display text-lg font-semibold">Email engagement</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-xl border border-border bg-card p-5 shadow-soft">
              <div className="mt-2 text-2xl font-semibold">{emailEng.counts.sent}</div>
              <div className="text-xs text-muted-foreground">Sent (30d)</div>
            </div>
            <div className="rounded-xl border border-border bg-card p-5 shadow-soft">
              <div className="mt-2 text-2xl font-semibold">{emailEng.openRate}%</div>
              <div className="text-xs text-muted-foreground">Open rate</div>
              <div className="mt-1 text-[11px] text-muted-foreground/70">{emailEng.counts.open} opens</div>
            </div>
            <div className="rounded-xl border border-border bg-card p-5 shadow-soft">
              <div className="mt-2 text-2xl font-semibold">{emailEng.clickRate}%</div>
              <div className="text-xs text-muted-foreground">Click rate</div>
              <div className="mt-1 text-[11px] text-muted-foreground/70">{emailEng.counts.click} clicks</div>
            </div>
            <div className="rounded-xl border border-border bg-card p-5 shadow-soft">
              <div className="mt-2 text-2xl font-semibold">{emailEng.counts.bounce}</div>
              <div className="text-xs text-muted-foreground">Bounces</div>
            </div>
            <div className="rounded-xl border border-border bg-card p-5 shadow-soft">
              <div className="mt-2 text-2xl font-semibold">{emailEng.counts.complaint}</div>
              <div className="text-xs text-muted-foreground">Complaints</div>
            </div>
          </div>
        </>
      )}


      {revenue && (
        <>
          <h2 className="mt-8 font-display text-lg font-semibold">Revenue</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-border bg-card p-5 shadow-soft">
              <DollarSign className="h-4 w-4 text-primary" />
              <div className="mt-2 text-2xl font-semibold">{revenue.currency} {(revenue.collected_cents / 100).toLocaleString()}</div>
              <div className="text-xs text-muted-foreground">Collected (90d)</div>
            </div>
            <div className="rounded-xl border border-border bg-card p-5 shadow-soft">
              <Clock className="h-4 w-4 text-primary" />
              <div className="mt-2 text-2xl font-semibold">{revenue.currency} {(revenue.outstanding_cents / 100).toLocaleString()}</div>
              <div className="text-xs text-muted-foreground">Outstanding</div>
            </div>
            <div className="rounded-xl border border-border bg-card p-5 shadow-soft">
              <AlertCircle className="h-4 w-4 text-primary" />
              <div className="mt-2 text-2xl font-semibold">{revenue.overdue_count}</div>
              <div className="text-xs text-muted-foreground">Unpaid invoices</div>
            </div>
            <div className="rounded-xl border border-border bg-card p-5 shadow-soft">
              <Receipt className="h-4 w-4 text-primary" />
              <div className="mt-2 text-2xl font-semibold">{revenue.invoice_count}</div>
              <div className="text-xs text-muted-foreground">Total invoices</div>
            </div>
          </div>
          <div className="mt-4 rounded-xl border border-border bg-card p-6 shadow-soft">
            <h3 className="font-display text-base font-semibold">Weekly collected</h3>
            <div className="mt-4 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={revenue.weekly}>
                  <defs>
                    <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.4} />
                      <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                  <XAxis dataKey="week" stroke="var(--color-muted-foreground)" fontSize={12} />
                  <YAxis stroke="var(--color-muted-foreground)" fontSize={12} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Area type="monotone" dataKey="collected" stroke="var(--color-primary)" fill="url(#revGrad)" name="Collected" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Message volume (14d)">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data.series}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
              <XAxis dataKey="date" stroke="var(--color-muted-foreground)" fontSize={12} />
              <YAxis stroke="var(--color-muted-foreground)" fontSize={12} />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend />
              <Line type="monotone" dataKey="inbound" stroke="var(--color-chart-2)" strokeWidth={2} dot={false} name="Inbound" />
              <Line type="monotone" dataKey="ai" stroke="var(--color-primary)" strokeWidth={2} dot={false} name="Agent replies" />
            </LineChart>
          </ResponsiveContainer>
        </Card>

        <Card title="Sales funnel">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={funnelData}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
              <XAxis dataKey="stage" stroke="var(--color-muted-foreground)" fontSize={12} />
              <YAxis stroke="var(--color-muted-foreground)" fontSize={12} />
              <Tooltip contentStyle={tooltipStyle} />
              <Bar dataKey="count" fill="var(--color-primary)" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Card>

        <Card title="Lead growth">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={deep.leadGrowth}>
              <defs>
                <linearGradient id="leadGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.4} />
                  <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
              <XAxis dataKey="date" stroke="var(--color-muted-foreground)" fontSize={12} />
              <YAxis stroke="var(--color-muted-foreground)" fontSize={12} />
              <Tooltip contentStyle={tooltipStyle} />
              <Area type="monotone" dataKey="total" stroke="var(--color-primary)" fill="url(#leadGrad)" name="Total leads" />
              <Bar dataKey="new" fill="var(--color-chart-2)" name="New" />
            </AreaChart>
          </ResponsiveContainer>
        </Card>

        <Card title="Avg response time (sec)">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={deep.responseSpeed}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
              <XAxis dataKey="date" stroke="var(--color-muted-foreground)" fontSize={12} />
              <YAxis stroke="var(--color-muted-foreground)" fontSize={12} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v: any) => [fmtDur(Number(v)), "avg"]} />
              <Bar dataKey="avgSec" fill="var(--color-chart-2)" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Card>

        <Card title={`AI vs Human handled — ${aiPct}% by AI`}>
          {totalHandled === 0 ? (
            <EmptyChart label="No replies yet in this window" />
          ) : (
            <div className="grid h-full grid-cols-2 items-center gap-4">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={deep.aiVsHuman} dataKey="value" nameKey="name" innerRadius={50} outerRadius={90} paddingAngle={3}>
                    {deep.aiVsHuman.map((e, i) => <Cell key={i} fill={e.color} />)}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} />
                </PieChart>
              </ResponsiveContainer>
              <div className="space-y-3 text-sm">
                <Row icon={<Bot className="h-4 w-4 text-primary" />} label="AI replies" value={deep.aiVsHuman[0].value} />
                <Row icon={<User className="h-4 w-4 text-foreground" />} label="Human replies" value={deep.aiVsHuman[1].value} />
                <div className="border-t border-border pt-3">
                  <Row icon={<Zap className="h-4 w-4 text-amber-500" />} label="AI conversations" value={deep.modeBreakdown.ai} />
                  <Row icon={<User className="h-4 w-4 text-muted-foreground" />} label="Manual mode" value={deep.modeBreakdown.manual} />
                </div>
              </div>
            </div>
          )}
        </Card>

        <Card title="Lead source performance">
          {deep.sourcePerformance.length === 0 ? (
            <EmptyChart label="No lead sources tracked yet" />
          ) : (
            <div className="h-full overflow-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="pb-2">Source</th>
                    <th className="pb-2 text-right">Leads</th>
                    <th className="pb-2 text-right">Won</th>
                    <th className="pb-2 text-right">Conv.</th>
                    <th className="pb-2 text-right">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {deep.sourcePerformance.map((s) => (
                    <tr key={s.source} className="border-t border-border">
                      <td className="py-2 font-medium">{s.source}</td>
                      <td className="py-2 text-right">{s.leads}</td>
                      <td className="py-2 text-right text-primary">{s.won}</td>
                      <td className="py-2 text-right">
                        <span className={s.conversion >= 20 ? "text-emerald-600 font-semibold" : ""}>{s.conversion}%</span>
                      </td>
                      <td className="py-2 text-right font-mono text-xs">${s.value.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Lead qualification breakdown">
          {deep.qualificationBreakdown.length === 0 ? (
            <EmptyChart label="No qualified leads yet" />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={deep.qualificationBreakdown} dataKey="value" nameKey="name" innerRadius={50} outerRadius={90} paddingAngle={3} label={(e: any) => `${e.name} (${e.value})`}>
                  {deep.qualificationBreakdown.map((e, i) => <Cell key={i} fill={e.color} />)}
                </Pie>
                <Tooltip contentStyle={tooltipStyle} />
              </PieChart>
            </ResponsiveContainer>
          )}
        </Card>

        <Card title="Agent performance">
          {deep.agentPerformance.length === 0 ? (
            <EmptyChart label="Assign agents to leads to see performance" />
          ) : (
            <div className="h-full overflow-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="pb-2">Agent</th>
                    <th className="pb-2 text-right">Leads</th>
                    <th className="pb-2 text-right">Won</th>
                    <th className="pb-2 text-right">Conv.</th>
                    <th className="pb-2 text-right">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {deep.agentPerformance.map((a) => (
                    <tr key={a.agent} className="border-t border-border">
                      <td className="py-2 font-medium">{a.agent}</td>
                      <td className="py-2 text-right">{a.leads}</td>
                      <td className="py-2 text-right text-primary">{a.won}</td>
                      <td className="py-2 text-right">
                        <span className={a.conversion >= 20 ? "text-emerald-600 font-semibold" : ""}>{a.conversion}%</span>
                      </td>
                      <td className="py-2 text-right font-mono text-xs">${a.value.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-card p-6 shadow-soft">
      <h2 className="font-display text-lg font-semibold">{title}</h2>
      <div className="mt-4 h-72">{children}</div>
    </div>
  );
}

function Row({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-2">{icon}<span className="text-muted-foreground">{label}</span></div>
      <span className="font-semibold">{value}</span>
    </div>
  );
}

function EmptyChart({ label }: { label: string }) {
  return <div className="grid h-full place-items-center text-sm text-muted-foreground">{label}</div>;
}
