import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { getDashboardOverview } from "@/lib/projects.functions";
import { Card } from "@/components/ui/card";
import { Loader2, TrendingUp, Users, MessageSquare, AlertCircle, FolderKanban, Bell, DollarSign, Clock } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";

export const Route = createFileRoute("/_authenticated/dashboard")({ component: Dashboard });

function Stat({ icon: Icon, label, value, sub, color = "text-primary" }: any) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-3">
        <div className={`grid h-10 w-10 place-items-center rounded-lg bg-muted ${color}`}>
          <Icon className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <div className="text-xs text-muted-foreground">{label}</div>
          <div className="text-xl font-semibold">{value}</div>
          {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
        </div>
      </div>
    </Card>
  );
}

function Dashboard() {
  const fn = useServerFn(getDashboardOverview);
  const { data, isLoading } = useQuery({ queryKey: ["dashboard-overview"], queryFn: () => fn() });

  if (isLoading || !data) {
    return <div className="flex h-full items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  const { stats, months, leaderboard } = data;
  const fmt = (n: number) => new Intl.NumberFormat().format(n);
  const money = (n: number) => `$${fmt(Math.round(n))}`;

  return (
    <div className="h-full overflow-auto p-6">
      <div className="mb-6">
        <h1 className="font-display text-2xl font-semibold">Operations dashboard</h1>
        <p className="text-sm text-muted-foreground">Workspace-wide overview across leads, deals, projects, and team.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={DollarSign} label="Total revenue" value={money(stats.revenueTotal)} sub={`${stats.wonDeals} won deals`} color="text-emerald-500" />
        <Stat icon={Users} label="Contacts" value={fmt(stats.contacts)} color="text-primary" />
        <Stat icon={MessageSquare} label="Conversations" value={fmt(stats.conversations)} color="text-blue-500" />
        <Stat icon={Bell} label="Unread alerts" value={fmt(stats.unreadNotifications)} color="text-amber-500" />
        <Stat icon={FolderKanban} label="Active projects" value={fmt(stats.activeProjects)} color="text-violet-500" />
        <Stat icon={Clock} label="Overdue tasks" value={fmt(stats.overdueTasks)} color="text-red-500" />
        <Stat icon={AlertCircle} label="Urgent leads" value={fmt(stats.urgentConvos)} color="text-orange-500" />
        <Stat icon={TrendingUp} label="Top agent" value={leaderboard[0]?.agent ?? "—"} sub={leaderboard[0] ? money(leaderboard[0].value) : ""} color="text-emerald-500" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="p-4 lg:col-span-2">
          <h2 className="mb-3 font-display text-base font-semibold">Revenue, last 6 months</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={months}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="month" stroke="hsl(var(--muted-foreground))" fontSize={12} />
                <YAxis stroke="hsl(var(--muted-foreground))" fontSize={12} />
                <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8 }} />
                <Bar dataKey="revenue" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-4">
          <h2 className="mb-3 font-display text-base font-semibold">Agent leaderboard</h2>
          {leaderboard.length === 0 ? (
            <p className="text-sm text-muted-foreground">No agent data yet.</p>
          ) : (
            <ul className="space-y-2">
              {leaderboard.map((a: any, i: number) => (
                <li key={a.agent} className="flex items-center justify-between rounded-md border border-border bg-background px-3 py-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="grid h-6 w-6 place-items-center rounded-full bg-primary/15 text-xs font-semibold text-primary">{i + 1}</span>
                    <span className="truncate text-sm font-medium">{a.agent}</span>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-semibold">{money(a.value)}</div>
                    <div className="text-[10px] text-muted-foreground">{a.won}/{a.leads} • {a.conversion}%</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
