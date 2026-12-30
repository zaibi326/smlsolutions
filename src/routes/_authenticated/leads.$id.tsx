import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getContactDetail, setFollowupsEnabled } from "@/lib/contacts.functions";
import { getContactTimeline } from "@/lib/timeline.functions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LeadSourceBadge } from "@/components/lead-source-badge";
import { ArrowLeft, Phone, Mail, Building2, Tag, Calendar, MessageSquare, Bell, BellOff, BellRing, Activity, User, Zap, CheckCircle2, XCircle, Clock } from "lucide-react";
import { ClientDetailsForm } from "@/components/client-details-form";
import { initials, formatRelativeTime } from "@/lib/format";
import { format } from "date-fns";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/leads/$id")({
  head: () => ({ meta: [{ title: "Lead Detail — SML Solutions" }] }),
  component: LeadDetailPage,
});

function LeadDetailPage() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const fetchDetail = useServerFn(getContactDetail);
  const fetchTimeline = useServerFn(getContactTimeline);
  const toggleFollowups = useServerFn(setFollowupsEnabled);
  const detail = useQuery({ queryKey: ["contact-detail", id], queryFn: () => fetchDetail({ data: { id } }) });
  const timeline = useQuery({ queryKey: ["contact-timeline", id], queryFn: () => fetchTimeline({ data: { contactId: id, limit: 200 } }) });

  if (detail.isLoading) return <div className="p-8 text-center text-sm text-muted-foreground">Loading…</div>;
  if (detail.error || !detail.data) return <div className="p-8 text-center text-sm text-destructive">Lead not found.</div>;

  const { contact, activities, conversations, reminders } = detail.data;
  const followupsOn = contact.followups_enabled !== false;
  const onToggleFollowups = async () => {
    try {
      await toggleFollowups({ data: { contact_ids: [id], enabled: !followupsOn } });
      qc.invalidateQueries({ queryKey: ["contact-detail", id] });
      qc.invalidateQueries({ queryKey: ["contacts"] });
      toast.success(followupsOn ? "Follow-ups paused" : "Follow-ups resumed");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="border-b border-border bg-card px-6 py-4">
        <Button asChild variant="ghost" size="sm" className="mb-3 gap-1">
          <Link to="/contacts"><ArrowLeft className="h-4 w-4" /> Back to Leads</Link>
        </Button>
        <div className="flex flex-wrap items-start gap-4">
          <div className="grid h-14 w-14 place-items-center rounded-full bg-primary/10 text-base font-semibold uppercase text-primary">
            {initials(contact.name, contact.phone)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-semibold">{contact.name || contact.phone}</h1>
              <LeadSourceBadge source={contact.lead_source} />
              <Badge variant="outline" className="capitalize">{(contact.lead_stage ?? "new").replace(/_/g, " ")}</Badge>
              {contact.lead_priority && contact.lead_priority !== "normal" && (
                <Badge variant="secondary" className="uppercase">{contact.lead_priority}</Badge>
              )}
            </div>
            <div className="mt-1 flex flex-wrap gap-3 text-sm text-muted-foreground">
              {contact.phone && <span className="flex items-center gap-1"><Phone className="h-3.5 w-3.5" />{contact.phone}</span>}
              {contact.email && <span className="flex items-center gap-1"><Mail className="h-3.5 w-3.5" />{contact.email}</span>}
              {contact.company_name && <span className="flex items-center gap-1"><Building2 className="h-3.5 w-3.5" />{contact.company_name}</span>}
            </div>
          </div>
          <Button size="sm" variant={followupsOn ? "outline" : "secondary"} className="gap-1 shrink-0" onClick={onToggleFollowups}>
            {followupsOn ? <><BellOff className="h-3.5 w-3.5" />Pause follow-ups</> : <><BellRing className="h-3.5 w-3.5" />Resume follow-ups</>}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 p-4 md:grid-cols-3 md:p-6">
        <Card className="md:col-span-1">
          <CardHeader className="pb-2"><CardTitle className="text-sm">Lead Information</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <Info label="Full Name" value={contact.name} />
            <Info label="Phone" value={contact.phone} />
            <Info label="Email" value={contact.email} />
            <Info label="Company" value={contact.company_name} />
            <Info label="Service" value={contact.service_interest} />
            <Info label="Source" value={contact.lead_source} />
            <Info label="Campaign" value={contact.campaign_name} />
            <Info label="Inquiry Date" value={contact.lead_source_at ? format(new Date(contact.lead_source_at), "PPp") : null} />
            <Info label="Lead Score" value={contact.lead_score?.toString()} />
            <Info label="Deal Value" value={contact.deal_value ? `${contact.currency || "USD"} ${contact.deal_value}` : null} />
            <Info label="Assigned Agent" value={contact.assigned_agent} />
            {(contact.tags?.length ?? 0) > 0 && (
              <div>
                <div className="text-[10px] uppercase text-muted-foreground">Tags</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {(contact.tags ?? []).map((t: string) => <Badge key={t} variant="outline" className="text-[10px] gap-1"><Tag className="h-2.5 w-2.5" />{t}</Badge>)}
                </div>
              </div>
            )}

            {contact.notes && <div><div className="text-[10px] uppercase text-muted-foreground">Notes</div><p className="mt-1 whitespace-pre-wrap text-sm">{contact.notes}</p></div>}
          </CardContent>
        </Card>

        <Card className="md:col-span-2">
          <CardContent className="p-3">
            <Tabs defaultValue="timeline">
              <TabsList className="flex h-auto w-full flex-wrap">
                <TabsTrigger value="timeline">Timeline</TabsTrigger>
                <TabsTrigger value="company">Company &amp; more</TabsTrigger>
                <TabsTrigger value="nurture">Nurture</TabsTrigger>
                <TabsTrigger value="convos">Chats ({conversations.length})</TabsTrigger>
                <TabsTrigger value="reminders">Reminders ({reminders.length})</TabsTrigger>
                <TabsTrigger value="activity">Activity</TabsTrigger>
              </TabsList>
              <TabsContent value="timeline" className="mt-3 space-y-2">
                {timeline.isLoading && <div className="text-sm text-muted-foreground">Loading…</div>}
                {timeline.data?.items?.length === 0 && <div className="text-sm text-muted-foreground">No timeline events.</div>}
                {timeline.data?.items?.map((it: any) => (
                  <div key={it.id} className="flex gap-2 rounded-md border border-border/60 p-2 text-sm">
                    <Activity className="mt-0.5 h-3.5 w-3.5 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-medium capitalize">{it.title.replace(/_/g, " ")}</span>
                        <span className="text-[10px] text-muted-foreground">{formatRelativeTime(it.at)}</span>
                      </div>
                      {it.body && <p className="text-xs text-muted-foreground">{it.body}</p>}
                    </div>
                  </div>
                ))}
              </TabsContent>
              <TabsContent value="company"><ClientDetailsForm contact={contact} /></TabsContent>
              <TabsContent value="nurture" className="mt-3">
                <NurtureTimeline contact={contact} activities={activities} />
              </TabsContent>
              <TabsContent value="convos" className="mt-3 space-y-2">
                {conversations.length === 0 && <div className="text-sm text-muted-foreground">No conversations.</div>}
                {conversations.map((c: any) => (
                  <Link key={c.id} to={`/inbox` as any} search={{ conv: c.id } as any} className="flex items-start gap-2 rounded-md border border-border p-3 hover:bg-accent/40">
                    <MessageSquare className="mt-0.5 h-4 w-4 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant="outline" className="text-[10px] capitalize">{c.channel}</Badge>
                        <span className="text-[10px] text-muted-foreground">{c.last_message_at ? formatRelativeTime(c.last_message_at) : ""}</span>
                      </div>
                      <div className="mt-1 truncate text-xs text-muted-foreground">{c.last_message_preview ?? "—"}</div>
                    </div>
                  </Link>
                ))}
              </TabsContent>
              <TabsContent value="reminders" className="mt-3 space-y-2">
                {reminders.length === 0 && <div className="text-sm text-muted-foreground">No reminders.</div>}
                {reminders.map((r: any) => (
                  <div key={r.id} className="flex items-start gap-2 rounded-md border border-border p-3">
                    <Bell className="mt-0.5 h-4 w-4 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-sm font-medium">{r.title}</div>
                        <Badge variant="outline" className="text-[10px] capitalize">{r.status}</Badge>
                      </div>
                      {r.note && <div className="mt-0.5 text-xs text-muted-foreground">{r.note}</div>}
                      <div className="mt-0.5 text-[10px] text-muted-foreground"><Calendar className="mr-1 inline h-3 w-3" />{formatRelativeTime(r.due_at)}</div>
                    </div>
                  </div>
                ))}
              </TabsContent>
              <TabsContent value="activity" className="mt-3 space-y-2">
                {activities.length === 0 && <div className="text-sm text-muted-foreground">No activity yet.</div>}
                {activities.map((a: any) => (
                  <div key={a.id} className="flex gap-2 border-l-2 border-primary/30 pl-3 text-sm">
                    <Activity className="mt-0.5 h-3.5 w-3.5 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div>{a.description ?? a.activity_type}</div>
                      <div className="text-[10px] uppercase text-muted-foreground">{a.activity_type} · {formatRelativeTime(a.created_at)}</div>
                    </div>
                  </div>
                ))}
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Info({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <div>
      <div className="text-[10px] uppercase text-muted-foreground">{label}</div>
      <div className="text-sm break-words">{value}</div>
    </div>
  );
}

const STAGES = ["1h", "24h", "72h", "7d"] as const;
const STAGE_LABEL: Record<string, string> = { "1h": "1 hour", "24h": "24 hours", "72h": "72 hours", "7d": "7 days", scheduled: "Scheduled", none: "Completed", stopped: "Stopped" };

function NurtureTimeline({ contact, activities }: { contact: any; activities: any[] }) {
  const stage: string = contact.followup_stage ?? "none";
  const nextAt = contact.next_followup_at as string | null;
  const lastAt = contact.last_followup_at as string | null;
  const attempts = (activities ?? []).filter((a) => a.activity_type === "followup_sent")
    .slice().sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

  const isActive = ["1h", "24h", "72h", "7d", "scheduled"].includes(stage);
  const stageIdx = STAGES.indexOf(stage as any);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-muted/30 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-primary" />
            <span className="text-sm font-medium">Nurture Sequence</span>
            <Badge variant={isActive ? "default" : "outline"} className="capitalize">
              {STAGE_LABEL[stage] ?? stage}
            </Badge>
          </div>
          <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
            {nextAt && <span className="flex items-center gap-1"><Clock className="h-3 w-3" />Next: {formatRelativeTime(nextAt)} ({format(new Date(nextAt), "PPp")})</span>}
            {lastAt && <span>Last sent: {formatRelativeTime(lastAt)}</span>}
          </div>
        </div>

        <div className="mt-3 flex items-center gap-1">
          {STAGES.map((s, i) => {
            const done = stageIdx === -1 ? (stage === "none") : i < stageIdx;
            const current = i === stageIdx;
            return (
              <div key={s} className="flex flex-1 items-center gap-1">
                <div className={`grid h-6 w-6 place-items-center rounded-full text-[10px] font-semibold ${done ? "bg-primary text-primary-foreground" : current ? "bg-primary/20 text-primary ring-2 ring-primary" : "bg-muted text-muted-foreground"}`}>
                  {done ? "✓" : i + 1}
                </div>
                <div className="text-[10px] text-muted-foreground">{s}</div>
                {i < STAGES.length - 1 && <div className={`h-px flex-1 ${done ? "bg-primary" : "bg-border"}`} />}
              </div>
            );
          })}
        </div>
      </div>

      <div>
        <div className="mb-2 text-xs font-medium uppercase text-muted-foreground">Follow-up Attempts ({attempts.length})</div>
        {attempts.length === 0 && (
          <div className="rounded-md border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            No follow-up attempts yet. {nextAt && <>First one scheduled {formatRelativeTime(nextAt)}.</>}
          </div>
        )}
        <ol className="relative space-y-2 border-l border-border pl-4">
          {attempts.map((a) => {
            const meta = a.metadata ?? {};
            const ok = meta.ok ?? (typeof a.description === "string" && !/fail|error/i.test(a.description));
            const channel = meta.channel ?? meta.modality ?? "—";
            const s = meta.followup_stage ?? meta.stage ?? "—";
            const lang = meta.language ?? meta.lang ?? null;
            return (
              <li key={a.id} className="relative rounded-md border border-border bg-card p-3">
                <span className={`absolute -left-[21px] top-3 grid h-4 w-4 place-items-center rounded-full ${ok ? "bg-green-500/15 text-green-600" : "bg-destructive/15 text-destructive"}`}>
                  {ok ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                </span>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <Badge variant="outline" className="text-[10px] uppercase">Stage {s}</Badge>
                    <Badge variant="secondary" className="text-[10px] capitalize">{channel}</Badge>
                    {lang && <Badge variant="outline" className="text-[10px]">{lang}</Badge>}
                    <Badge variant={ok ? "default" : "destructive"} className="text-[10px]">{ok ? "Sent" : "Failed"}</Badge>
                  </div>
                  <span className="text-[10px] text-muted-foreground">{format(new Date(a.created_at), "PPp")}</span>
                </div>
                {a.description && <p className="mt-1 text-xs text-muted-foreground break-words">{a.description}</p>}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
