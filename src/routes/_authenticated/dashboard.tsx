import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getDashboardOverview } from "@/lib/projects.functions";
import {
  getManagerControls,
  completeReminder,
  reassignContact,
  listWorkspaceAgents,
  getMyWork,
} from "@/lib/manager.functions";
import { getResponseMetrics } from "@/lib/sla.functions";
import { getMonitoringAlerts } from "@/lib/monitoring.functions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Loader2,
  TrendingUp,
  Users,
  MessageSquare,
  AlertCircle,
  FolderKanban,
  Bell,
  DollarSign,
  Clock,
  Flame,
  Snowflake,
  CheckCircle2,
  CalendarDays,
  ListTodo,
  Target,
  ShieldAlert,
  MailX,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { toast } from "sonner";
import { TeamScheduleCalendar } from "@/components/team-schedule-calendar";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — SML Solutions" }] }), component: Dashboard });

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

function timeAgo(iso?: string | null) {
  if (!iso) return "—";
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function Dashboard() {
  const fn = useServerFn(getDashboardOverview);
  const mgrFn = useServerFn(getManagerControls);
  const agentsFn = useServerFn(listWorkspaceAgents);
  const completeFn = useServerFn(completeReminder);
  const reassignFn = useServerFn(reassignContact);
  const qc = useQueryClient();

  const overview = useQuery({ queryKey: ["dashboard-overview"], queryFn: () => fn() });
  const controls = useQuery({
    queryKey: ["manager-controls"],
    queryFn: () => mgrFn(),
    refetchInterval: 30_000,
  });
  const agents = useQuery({ queryKey: ["workspace-agents"], queryFn: () => agentsFn() });
  const myWorkFn = useServerFn(getMyWork);
  const myWork = useQuery({ queryKey: ["my-work"], queryFn: () => myWorkFn(), refetchInterval: 60_000 });
  const slaFn = useServerFn(getResponseMetrics);
  const sla = useQuery({
    queryKey: ["sla-metrics", 14],
    queryFn: () => slaFn({ data: { days: 14, slaMinutes: 60 } }),
    refetchInterval: 60_000,
  });
  const monitoringFn = useServerFn(getMonitoringAlerts);
  const monitoring = useQuery({
    queryKey: ["monitoring-alerts"],
    queryFn: () => monitoringFn(),
    refetchInterval: 60_000,
  });

  if (overview.isLoading || !overview.data) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const { stats, months, leaderboard } = overview.data;
  const fmt = (n: number) => new Intl.NumberFormat().format(n);
  const money = (n: number) => `$${fmt(Math.round(n))}`;

  const handleComplete = async (id: string) => {
    try {
      await completeFn({ data: { id } });
      toast.success("Reminder completed");
      qc.invalidateQueries({ queryKey: ["manager-controls"] });
    } catch (e: any) {
      toast.error(e.message ?? "Failed");
    }
  };

  const handleReassign = async (contact_id: string, agent_id: string) => {
    try {
      await reassignFn({ data: { contact_id, agent_id: agent_id === "__unassign" ? null : agent_id } });
      toast.success("Reassigned");
      qc.invalidateQueries({ queryKey: ["manager-controls"] });
    } catch (e: any) {
      toast.error(e.message ?? "Failed");
    }
  };

  return (
    <div className="h-full overflow-auto p-6">
      <div className="mb-6">
        <h1 className="font-display text-2xl font-semibold">Manager dashboard</h1>
        <p className="text-sm text-muted-foreground">
          Workspace-wide visibility across inbox, leads, deals, and team performance.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={DollarSign} label="Total revenue" value={money(stats.revenueTotal)} sub={`${stats.wonDeals} won deal${stats.wonDeals === 1 ? "" : "s"}`} color="text-emerald-500" />
        <Stat icon={Users} label="Contacts" value={fmt(stats.contacts)} color="text-primary" />
        <Stat icon={MessageSquare} label="Conversations" value={fmt(stats.conversations)} color="text-blue-500" />
        <Stat icon={Bell} label="Unread alerts" value={fmt(stats.unreadNotifications)} color="text-amber-500" />
        <Stat icon={FolderKanban} label="Active projects" value={fmt(stats.activeProjects)} color="text-violet-500" />
        <Stat icon={Clock} label="Overdue tasks" value={fmt(stats.overdueTasks)} color="text-red-500" />
        <Stat icon={AlertCircle} label="Urgent leads" value={fmt(stats.urgentConvos)} color="text-orange-500" />
        <Stat icon={TrendingUp} label="Top agent" value={leaderboard[0]?.agent ?? "—"} sub={leaderboard[0] ? money(leaderboard[0].value) : ""} color="text-emerald-500" />
      </div>

      {sla.data && (
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <Card className="p-4">
            <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Avg first response</div>
            <div className="mt-1 font-display text-2xl font-semibold">{sla.data.firstResponseAvgMin}m</div>
            <div className="text-[10px] text-muted-foreground">{sla.data.totalConvos ? `${sla.data.respondedConvos}/${sla.data.totalConvos} replied` : "No new chats in this period"}</div>
          </Card>
          <Card className="p-4">
            <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Avg reply time</div>
            <div className="mt-1 font-display text-2xl font-semibold">{sla.data.replyAvgMin}m</div>
          </Card>
          <Card className="p-4">
            <div className="text-[10px] uppercase tracking-wide text-muted-foreground">SLA breached (&gt;60m)</div>
            <div className={`mt-1 font-display text-2xl font-semibold ${sla.data.breachedPct > 20 ? "text-red-500" : sla.data.breachedPct > 10 ? "text-amber-500" : "text-emerald-500"}`}>
              {sla.data.breachedPct}%
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Waiting now</div>
            <div className={`mt-1 font-display text-2xl font-semibold ${sla.data.waitingNow > 0 ? "text-amber-500" : ""}`}>
              {sla.data.waitingNow}
            </div>
            <div className="text-[10px] text-muted-foreground">Inbound, no reply yet</div>
          </Card>
        </div>
      )}

      {/* My Work — per-user team dashboard */}
      <div className="mt-6">
        <h2 className="mb-3 font-display text-lg font-semibold">My work</h2>
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="p-4">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <ListTodo className="h-4 w-4 text-violet-500" /> Assigned tasks
              <Badge variant="secondary" className="ml-auto text-[10px]">{myWork.data?.tasks.length ?? 0}</Badge>
            </div>
            {(myWork.data?.tasks.length ?? 0) === 0 ? (
              <p className="text-sm text-muted-foreground">No open tasks assigned to you.</p>
            ) : (
              <ul className="space-y-2">
                {myWork.data!.tasks.slice(0, 8).map((t: any) => (
                  <li key={t.id} className="rounded-md border border-border bg-background p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">{t.title}</span>
                      {t.overdue ? (
                        <Badge variant="destructive" className="text-[10px]">Overdue</Badge>
                      ) : t.due_date ? (
                        <Badge variant="outline" className="text-[10px]">{t.due_date}</Badge>
                      ) : null}
                    </div>
                    <div className="text-[11px] text-muted-foreground truncate">{t.project_name}</div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-4">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <Target className="h-4 w-4 text-amber-500" /> Upcoming deadlines
              <Badge variant="secondary" className="ml-auto text-[10px]">{myWork.data?.projectDeadlines.length ?? 0}</Badge>
            </div>
            {(myWork.data?.projectDeadlines.length ?? 0) === 0 ? (
              <p className="text-sm text-muted-foreground">No upcoming project deadlines (next 14 days).</p>
            ) : (
              <ul className="space-y-2">
                {myWork.data!.projectDeadlines.map((p: any) => (
                  <li key={p.id} className="rounded-md border border-border bg-background p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">{p.name}</span>
                      <Badge variant="outline" className="text-[10px]">{p.due_date}</Badge>
                    </div>
                    <div className="text-[11px] text-muted-foreground">{p.status} • {p.priority}</div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-4">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <CalendarDays className="h-4 w-4 text-blue-500" /> Meeting schedule
              <Badge variant="secondary" className="ml-auto text-[10px]">{myWork.data?.appointments.length ?? 0}</Badge>
            </div>
            {(myWork.data?.appointments.length ?? 0) === 0 ? (
              <p className="text-sm text-muted-foreground">No appointments in the next 7 days.</p>
            ) : (
              <ul className="space-y-2">
                {myWork.data!.appointments.map((a: any) => (
                  <li key={a.id} className="rounded-md border border-border bg-background p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">{a.title || "Meeting"}</span>
                      <Badge variant="outline" className="text-[10px]">{a.status}</Badge>
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {new Date(a.scheduled_at).toLocaleString()} • {a.customer_name || "—"}
                    </div>
                    {a.external_url && (
                      <a href={a.external_url} target="_blank" rel="noreferrer" className="text-[11px] text-primary hover:underline">Join link</a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      {/* Meeting schedule calendar — team-wide for managers, personal for agents */}
      <div className="mt-6">
        <TeamScheduleCalendar />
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

      {/* Team-wide inbox overview */}
      <Card className="mt-6 p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-base font-semibold flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-blue-500" /> Team inbox overview
          </h2>
          <Link to="/inbox" className="text-xs text-primary hover:underline">Open inbox →</Link>
        </div>
        {controls.isLoading ? (
          <div className="py-6 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : (controls.data?.inbox.length ?? 0) === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">No recent conversations.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr><th className="py-2 pr-3">Contact</th><th className="pr-3">Agent</th><th className="pr-3">Last message</th><th className="pr-3">Preview</th><th className="pr-3">Priority</th><th></th></tr>
              </thead>
              <tbody>
                {controls.data!.inbox.map((c: any) => (
                  <tr key={c.id} className="border-t border-border">
                    <td className="py-2 pr-3 font-medium">{c.contact_name}<div className="text-[10px] text-muted-foreground">{c.contact_phone}</div></td>
                    <td className="pr-3 text-muted-foreground">{c.agent}</td>
                    <td className="pr-3 text-muted-foreground">{timeAgo(c.last_message_at)}</td>
                    <td className="pr-3 truncate max-w-[260px] text-muted-foreground">{c.preview || "—"}</td>
                    <td className="pr-3">
                      {c.priority >= 80 || c.urgency === "high" ? (
                        <Badge variant="destructive" className="text-[10px]">URGENT</Badge>
                      ) : c.unread > 0 ? (
                        <Badge className="text-[10px]">{c.unread} new</Badge>
                      ) : (
                        <Badge variant="secondary" className="text-[10px]">{c.mode}</Badge>
                      )}
                    </td>
                    <td className="text-right">
                      <Button asChild size="sm" variant="ghost"><Link to="/inbox">Open</Link></Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Urgent + overdue controls */}
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="p-4">
          <h2 className="mb-3 font-display text-base font-semibold flex items-center gap-2">
            <Flame className="h-4 w-4 text-orange-500" /> Urgent leads
          </h2>
          {(controls.data?.urgentLeads.length ?? 0) === 0 ? (
            <p className="text-sm text-muted-foreground">No urgent leads.</p>
          ) : (
            <ul className="space-y-2">
              {controls.data!.urgentLeads.slice(0, 8).map((l: any) => (
                <li key={l.id} className="rounded-md border border-border bg-background p-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium truncate">{l.name ?? l.phone}</span>
                    <Badge variant="destructive" className="text-[10px]">score {l.lead_score ?? 0}</Badge>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-muted-foreground truncate">{l.agent_name}</span>
                    <Select onValueChange={(v) => handleReassign(l.id, v)}>
                      <SelectTrigger className="h-7 w-[120px] text-xs"><SelectValue placeholder="Reassign" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__unassign">Unassign</SelectItem>
                        {(agents.data?.agents ?? []).map((a) => (
                          <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-4">
          <h2 className="mb-3 font-display text-base font-semibold flex items-center gap-2">
            <Clock className="h-4 w-4 text-red-500" /> Overdue follow-ups
          </h2>
          {(controls.data?.overdueReminders.length ?? 0) === 0 ? (
            <p className="text-sm text-muted-foreground">No overdue reminders.</p>
          ) : (
            <ul className="space-y-2">
              {controls.data!.overdueReminders.slice(0, 8).map((r: any) => (
                <li key={r.id} className="rounded-md border border-border bg-background p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium truncate">{r.title}</span>
                    <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => handleComplete(r.id)}>
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    </Button>
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Due {timeAgo(r.due_at)} • {r.agent_name}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-4">
          <h2 className="mb-3 font-display text-base font-semibold flex items-center gap-2">
            <Snowflake className="h-4 w-4 text-cyan-500" /> Stale leads (48h+)
          </h2>
          {(controls.data?.staleLeads.length ?? 0) === 0 ? (
            <p className="text-sm text-muted-foreground">No stale leads.</p>
          ) : (
            <ul className="space-y-2">
              {controls.data!.staleLeads.slice(0, 8).map((l: any) => (
                <li key={l.id} className="rounded-md border border-border bg-background p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium truncate">{l.name ?? l.phone}</span>
                    <Badge variant="outline" className="text-[10px]">{l.lead_stage}</Badge>
                  </div>
                  <div className="mt-1 flex items-center justify-between">
                    <span className="text-[11px] text-muted-foreground truncate">{l.agent_name}</span>
                    <span className="text-[11px] text-muted-foreground">{timeAgo(l.last_contacted_at)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Monitoring & Alerts — delivery failures + missed automated follow-ups */}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-red-500" /> Delivery failures (24h)
            </h2>
            <Badge variant={monitoring.data?.counts.failures24h ? "destructive" : "secondary"} className="text-[10px]">
              {monitoring.data?.counts.failures24h ?? 0}
            </Badge>
          </div>
          {!monitoring.data || monitoring.data.failures.length === 0 ? (
            <p className="text-sm text-muted-foreground">No SMS / Email / WhatsApp failures in the last 24h.</p>
          ) : (
            <>
              <div className="mb-2 flex flex-wrap gap-1">
                {Object.entries(monitoring.data.counts.byChannel).map(([ch, n]) => (
                  <Badge key={ch} variant="outline" className="text-[10px]">{ch}: {n}</Badge>
                ))}
              </div>
              <ul className="space-y-2 max-h-72 overflow-auto">
                {monitoring.data.failures.map((f: any) => (
                  <li key={f.id} className="rounded-md border border-border bg-background p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">{f.to_address}</span>
                      <Badge variant="outline" className="text-[10px]">{f.channel}</Badge>
                    </div>
                    <div className="text-[11px] text-red-500 truncate">{f.error ?? "Unknown error"}</div>
                    <div className="text-[10px] text-muted-foreground">{timeAgo(f.created_at)}</div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>

        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <MailX className="h-4 w-4 text-amber-500" /> Missed follow-ups
            </h2>
            <Badge variant={monitoring.data?.counts.missedFollowups ? "destructive" : "secondary"} className="text-[10px]">
              {monitoring.data?.counts.missedFollowups ?? 0}
            </Badge>
          </div>
          {!monitoring.data || monitoring.data.missed.length === 0 ? (
            <p className="text-sm text-muted-foreground">All nurture follow-ups are on schedule.</p>
          ) : (
            <ul className="space-y-2 max-h-72 overflow-auto">
              {monitoring.data.missed.map((m: any) => (
                <li key={m.id} className="rounded-md border border-border bg-background p-2">
                  <div className="flex items-center justify-between gap-2">
                    <Link to="/leads/$id" params={{ id: m.id }} className="truncate text-sm font-medium hover:underline">
                      {m.name ?? m.phone ?? m.email ?? "Lead"}
                    </Link>
                    <Badge variant="outline" className="text-[10px]">stage {m.followup_stage}</Badge>
                  </div>
                  <div className="text-[11px] text-amber-500">Due {timeAgo(m.next_followup_at)} — not sent yet</div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
