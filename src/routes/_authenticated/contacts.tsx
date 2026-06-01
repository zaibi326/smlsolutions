import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { supabase } from "@/integrations/supabase/client";
import { listContacts, updateContact, getContactDetail, quickContactAction } from "@/lib/contacts.functions";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RealtimeStatus } from "@/components/realtime-status";
import { initials, formatRelativeTime } from "@/lib/format";
import { toast } from "sonner";
import { Filter, X, CheckCircle2, Flame, CalendarClock, Phone, Mail, MessageSquare, Activity, Bell } from "lucide-react";
import { cn } from "@/lib/utils";

const opts = queryOptions({ queryKey: ["contacts"], queryFn: () => listContacts() });

export const Route = createFileRoute("/_authenticated/contacts")({
  head: () => ({ meta: [{ title: "Contacts — Inboxly" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(opts),
  component: ContactsPage,
});

const QUAL_COLORS: Record<string, string> = {
  new: "bg-muted text-muted-foreground", qualified: "bg-success/15 text-success",
  unqualified: "bg-destructive/15 text-destructive", customer: "bg-primary/15 text-primary",
};

const QUALS = ["new", "qualified", "unqualified", "customer"] as const;
const STAGES = ["new", "contacted", "qualified", "proposal", "won", "lost"] as const;
const FOLLOWUPS = ["none", "scheduled", "in_progress", "completed", "stopped"] as const;
type ScoreBucket = "all" | "hot" | "warm" | "cold";

function ContactsPage() {
  const { data } = useSuspenseQuery(opts);
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [qualFilter, setQualFilter] = useState<string[]>([]);
  const [stageFilter, setStageFilter] = useState<string[]>([]);
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [scoreBucket, setScoreBucket] = useState<ScoreBucket>("all");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [rtConnected, setRtConnected] = useState(true);

  // Realtime: contacts + lead_activities + lead_reminders
  useEffect(() => {
    const ch = supabase.channel(`contacts-rt-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "contacts" }, () => qc.invalidateQueries({ queryKey: ["contacts"] }))
      .on("postgres_changes", { event: "*", schema: "public", table: "lead_activities" }, (p: any) => {
        qc.invalidateQueries({ queryKey: ["contact-detail", p.new?.contact_id ?? p.old?.contact_id] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "lead_reminders" }, (p: any) => {
        qc.invalidateQueries({ queryKey: ["contact-detail", p.new?.contact_id ?? p.old?.contact_id] });
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") setRtConnected(true);
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") setRtConnected(false);
      });
    const onFocus = () => qc.invalidateQueries({ queryKey: ["contacts"] });
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    return () => {
      supabase.removeChannel(ch);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
    };
  }, [qc]);

  const allTags = useMemo(() => {
    const s = new Set<string>();
    for (const c of data.contacts) for (const t of (c.tags ?? [])) s.add(t);
    return Array.from(s).sort();
  }, [data.contacts]);

  const allSources = useMemo(() => {
    const s = new Set<string>();
    for (const c of data.contacts) if (c.lead_source) s.add(c.lead_source);
    return Array.from(s).sort();
  }, [data.contacts]);

  const toggle = (arr: string[], set: (v: string[]) => void, v: string) =>
    set(arr.includes(v) ? arr.filter(x => x !== v) : [...arr, v]);

  const filtered = data.contacts.filter((c: any) => {
    const text = [c.name, c.phone, c.email, c.service_interest, c.campaign_name, ...(c.tags ?? [])].filter(Boolean).join(" ").toLowerCase();
    if (q && !text.includes(q.toLowerCase())) return false;
    if (qualFilter.length && !qualFilter.includes(c.qualification ?? "new")) return false;
    if (stageFilter.length && !stageFilter.includes(c.lead_stage ?? "new")) return false;
    if (tagFilter.length && !tagFilter.every(t => (c.tags ?? []).includes(t))) return false;
    if (sourceFilter !== "all" && (c.lead_source ?? "") !== sourceFilter) return false;
    const score = c.lead_score ?? 0;
    if (scoreBucket === "hot" && score < 70) return false;
    if (scoreBucket === "warm" && (score < 40 || score >= 70)) return false;
    if (scoreBucket === "cold" && score >= 40) return false;
    return true;
  });

  const activeCount = qualFilter.length + stageFilter.length + tagFilter.length + (scoreBucket !== "all" ? 1 : 0) + (sourceFilter !== "all" ? 1 : 0);
  const clearAll = () => { setQualFilter([]); setStageFilter([]); setTagFilter([]); setScoreBucket("all"); setSourceFilter("all"); };

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-6 py-4">
        <div>
          <h1 className="font-display text-2xl font-semibold">Contacts</h1>
          <p className="text-sm text-muted-foreground">{filtered.length} of {data.contacts.length} leads</p>
        </div>
        <div className="flex items-center gap-2">
          <Input placeholder="Search name, phone, tag, service..." value={q} onChange={(e) => setQ(e.target.value)} className="w-64" />
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="gap-2">
                <Filter className="h-4 w-4" /> Filters
                {activeCount > 0 && <Badge className="ml-1 h-5 px-1.5">{activeCount}</Badge>}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 space-y-4">
              <FilterGroup label="Score">
                <div className="flex gap-1">
                  {(["all","hot","warm","cold"] as ScoreBucket[]).map(b => (
                    <Chip key={b} active={scoreBucket===b} onClick={() => setScoreBucket(b)}>
                      {b === "hot" ? "🔥 Hot 70+" : b === "warm" ? "Warm 40-69" : b === "cold" ? "Cold <40" : "All"}
                    </Chip>
                  ))}
                </div>
              </FilterGroup>
              <FilterGroup label="Qualification">
                <div className="flex flex-wrap gap-1">
                  {QUALS.map(s => <Chip key={s} active={qualFilter.includes(s)} onClick={() => toggle(qualFilter, setQualFilter, s)}>{s}</Chip>)}
                </div>
              </FilterGroup>
              <FilterGroup label="Pipeline stage">
                <div className="flex flex-wrap gap-1">
                  {STAGES.map(s => <Chip key={s} active={stageFilter.includes(s)} onClick={() => toggle(stageFilter, setStageFilter, s)}>{s}</Chip>)}
                </div>
              </FilterGroup>
              {allSources.length > 0 && (
                <FilterGroup label="Source">
                  <Select value={sourceFilter} onValueChange={setSourceFilter}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All sources</SelectItem>
                      {allSources.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </FilterGroup>
              )}
              {allTags.length > 0 && (
                <FilterGroup label="Tags">
                  <div className="flex flex-wrap gap-1 max-h-32 overflow-auto">
                    {allTags.map(t => <Chip key={t} active={tagFilter.includes(t)} onClick={() => toggle(tagFilter, setTagFilter, t)}>{t}</Chip>)}
                  </div>
                </FilterGroup>
              )}
              {activeCount > 0 && (
                <Button variant="ghost" size="sm" className="w-full gap-1" onClick={clearAll}>
                  <X className="h-3 w-3" /> Clear all filters
                </Button>
              )}
            </PopoverContent>
          </Popover>
        </div>
      </header>
      <div className="scrollbar-thin flex-1 overflow-auto p-6">
        <div className="overflow-hidden rounded-lg border border-border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-secondary/60 text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Contact</th>
                <th className="px-4 py-3">Stage</th>
                <th className="px-4 py-3">Score</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Service</th>
                <th className="px-4 py-3">Next Follow-up</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr><td colSpan={7} className="p-12 text-center text-muted-foreground">No contacts match these filters.</td></tr>
              )}
              {filtered.map((c: any) => {
                const score = c.lead_score ?? 0;
                const scoreColor = score >= 70 ? "text-destructive font-semibold" : score >= 40 ? "text-amber-600" : "text-muted-foreground";
                const overdue = c.next_followup_at && new Date(c.next_followup_at).getTime() < Date.now();
                return (
                  <tr key={c.id} className="cursor-pointer border-t border-border hover:bg-accent/30" onClick={() => setActiveId(c.id)}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="grid h-9 w-9 place-items-center rounded-full bg-primary/10 text-xs font-semibold uppercase text-primary">{initials(c.name, c.phone)}</div>
                        <div>
                          <div className="font-medium">{c.name ?? "—"}</div>
                          <div className="font-mono text-xs text-muted-foreground">{c.phone}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3"><Badge variant="outline" className="text-[10px] capitalize">{(c.lead_stage ?? "new").replace("_", " ")}</Badge></td>
                    <td className={cn("px-4 py-3 tabular-nums", scoreColor)}>
                      {score >= 70 && <Flame className="mr-1 inline h-3 w-3" />}
                      {score}
                    </td>
                    <td className="px-4 py-3 text-xs">{c.lead_source ?? <span className="text-muted-foreground">—</span>}</td>
                    <td className="px-4 py-3 text-xs">{c.service_interest ?? <span className="text-muted-foreground">—</span>}</td>
                    <td className="px-4 py-3 text-xs">
                      {c.next_followup_at
                        ? <span className={overdue ? "font-medium text-destructive" : ""}>{formatRelativeTime(c.next_followup_at)}</span>
                        : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <Button size="sm" variant="ghost" onClick={() => setActiveId(c.id)}>Open</Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      {activeId && <ContactDetailSheet id={activeId} onClose={() => setActiveId(null)} />}
    </div>
  );
}

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-xs font-medium uppercase text-muted-foreground">{label}</div>
      {children}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={cn(
      "rounded-md border px-2 py-1 text-xs transition-colors",
      active ? "border-primary bg-primary/10 text-primary" : "border-border bg-background hover:bg-accent"
    )}>{children}</button>
  );
}

function ContactDetailSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const detail = useQuery({
    queryKey: ["contact-detail", id],
    queryFn: () => getContactDetail({ data: { id } }),
  });

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        {detail.isLoading && <div className="p-8 text-center text-sm text-muted-foreground">Loading…</div>}
        {detail.data && <ContactDetailBody {...detail.data} />}
      </SheetContent>
    </Sheet>
  );
}

function ContactDetailBody({ contact, activities, conversations, reminders }: any) {
  return (
    <>
      <SheetHeader>
        <SheetTitle className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-full bg-primary/10 text-xs font-semibold uppercase text-primary">
            {initials(contact.name, contact.phone)}
          </div>
          <div>
            <div>{contact.name || contact.phone}</div>
            <div className="flex items-center gap-2 text-xs font-normal text-muted-foreground">
              {contact.phone && <span className="flex items-center gap-1"><Phone className="h-3 w-3" />{contact.phone}</span>}
              {contact.email && <span className="flex items-center gap-1"><Mail className="h-3 w-3" />{contact.email}</span>}
            </div>
          </div>
        </SheetTitle>
      </SheetHeader>

      <QuickActions contactId={contact.id} />

      <Tabs defaultValue="details" className="mt-4">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="details">Details</TabsTrigger>
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
          <TabsTrigger value="convos">Chats ({conversations.length})</TabsTrigger>
          <TabsTrigger value="reminders">Reminders ({reminders.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="details"><EditContactForm contact={contact} /></TabsContent>
        <TabsContent value="timeline"><Timeline activities={activities} /></TabsContent>
        <TabsContent value="convos"><Conversations convos={conversations} /></TabsContent>
        <TabsContent value="reminders"><Reminders reminders={reminders} /></TabsContent>
      </Tabs>
    </>
  );
}

function QuickActions({ contactId }: { contactId: string }) {
  const fn = useServerFn(quickContactAction);
  const qc = useQueryClient();
  const run = async (action: any, followup_hours?: number, label?: string) => {
    try {
      await fn({ data: { contact_id: contactId, action, followup_hours } });
      qc.invalidateQueries({ queryKey: ["contact-detail", contactId] });
      qc.invalidateQueries({ queryKey: ["contacts"] });
      toast.success(label || "Updated");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
  };
  return (
    <div className="mt-4 flex flex-wrap gap-2">
      <Button size="sm" variant="outline" className="gap-1" onClick={() => run("mark_contacted", undefined, "Marked contacted")}><CheckCircle2 className="h-3.5 w-3.5" />Contacted</Button>
      <Button size="sm" variant="outline" className="gap-1" onClick={() => run("mark_qualified", undefined, "Qualified")}><Flame className="h-3.5 w-3.5" />Qualified</Button>
      <Button size="sm" variant="outline" className="gap-1" onClick={() => run("mark_booked", undefined, "Won")}>Won</Button>
      <Popover>
        <PopoverTrigger asChild>
          <Button size="sm" variant="outline" className="gap-1"><CalendarClock className="h-3.5 w-3.5" />Schedule follow-up</Button>
        </PopoverTrigger>
        <PopoverContent className="w-48 p-2">
          {[1, 24, 72, 168].map(h => (
            <Button key={h} size="sm" variant="ghost" className="w-full justify-start" onClick={() => run("schedule_followup", h, `Follow-up in ${h}h`)}>
              {h === 1 ? "1 hour" : h === 24 ? "Tomorrow" : h === 72 ? "3 days" : "1 week"}
            </Button>
          ))}
        </PopoverContent>
      </Popover>
      <Button size="sm" variant="ghost" className="ml-auto text-destructive" onClick={() => run("mark_lost", undefined, "Marked lost")}>Lost</Button>
    </div>
  );
}

function EditContactForm({ contact }: { contact: any }) {
  const [name, setName] = useState(contact.name ?? "");
  const [email, setEmail] = useState(contact.email ?? "");
  const [qualification, setQ] = useState(contact.qualification ?? "new");
  const [stage, setStage] = useState(contact.lead_stage ?? "new");
  const [score, setScore] = useState(contact.lead_score ?? 0);
  const [source, setSource] = useState(contact.lead_source ?? "");
  const [campaign, setCampaign] = useState(contact.campaign_name ?? "");
  const [service, setService] = useState(contact.service_interest ?? "");
  const [followupStage, setFollowupStage] = useState(contact.followup_stage ?? "none");
  const [notes, setNotes] = useState(contact.notes ?? "");
  const [tags, setTags] = useState((contact.tags ?? []).join(", "));
  const [dealValue, setDealValue] = useState(contact.deal_value ?? 0);
  const [priority, setPriority] = useState(contact.lead_priority ?? "normal");
  const fn = useServerFn(updateContact);
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await fn({ data: {
        id: contact.id, name: name || null, email: email || null, qualification: qualification as any,
        lead_stage: stage as any, lead_score: Number(score), notes: notes || null,
        lead_source: source || null, campaign_name: campaign || null, service_interest: service || null,
        followup_stage: followupStage as any, deal_value: Number(dealValue) || 0,
        lead_priority: priority as any,
        tags: tags.split(",").map((t: string) => t.trim()).filter(Boolean),
      }});
      qc.invalidateQueries({ queryKey: ["contacts"] });
      qc.invalidateQueries({ queryKey: ["contact-detail", contact.id] });
      toast.success("Contact saved");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Save failed"); }
    finally { setSaving(false); }
  };

  return (
    <div className="mt-4 space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><Label>Email</Label><Input value={email} onChange={(e) => setEmail(e.target.value)} /></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div><Label>Pipeline stage</Label>
          <Select value={stage} onValueChange={setStage}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{STAGES.map(o => <SelectItem key={o} value={o} className="capitalize">{o.replace("_", " ")}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label>Qualification</Label>
          <Select value={qualification} onValueChange={setQ}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{QUALS.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div><Label>Lead score (0–100)</Label><Input type="number" value={score} onChange={(e) => setScore(Number(e.target.value))} /></div>
        <div><Label>Deal value</Label><Input type="number" value={dealValue} onChange={(e) => setDealValue(Number(e.target.value))} /></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div><Label>Lead source</Label><Input placeholder="instagram, meta ads…" value={source} onChange={(e) => setSource(e.target.value)} /></div>
        <div><Label>Campaign</Label><Input value={campaign} onChange={(e) => setCampaign(e.target.value)} /></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div><Label>Service interest</Label><Input value={service} onChange={(e) => setService(e.target.value)} /></div>
        <div><Label>Priority</Label>
          <Select value={priority} onValueChange={setPriority}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="low">Low</SelectItem>
              <SelectItem value="normal">Normal</SelectItem>
              <SelectItem value="high">High</SelectItem>
              <SelectItem value="vip">VIP</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div><Label>Follow-up stage</Label>
        <Select value={followupStage} onValueChange={setFollowupStage}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>{FOLLOWUPS.map(o => <SelectItem key={o} value={o} className="capitalize">{o.replace("_", " ")}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div><Label>Tags (comma separated)</Label><Input value={tags} onChange={(e) => setTags(e.target.value)} /></div>
      <div><Label>Internal notes</Label><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} /></div>
      <Button onClick={save} disabled={saving} className="w-full gradient-brand border-0 text-white">{saving ? "Saving…" : "Save changes"}</Button>
    </div>
  );
}

function Timeline({ activities }: { activities: any[] }) {
  if (activities.length === 0) return <div className="mt-6 text-center text-sm text-muted-foreground">No activity yet.</div>;
  return (
    <div className="mt-4 space-y-3">
      {activities.map((a) => (
        <div key={a.id} className="flex gap-3 border-l-2 border-primary/30 pl-3">
          <Activity className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <div className="text-sm">{a.description ?? a.activity_type}</div>
            <div className="text-[10px] uppercase text-muted-foreground">{a.activity_type} · {formatRelativeTime(a.created_at)}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function Conversations({ convos }: { convos: any[] }) {
  if (convos.length === 0) return <div className="mt-6 text-center text-sm text-muted-foreground">No conversations.</div>;
  return (
    <div className="mt-4 space-y-2">
      {convos.map((c) => (
        <a key={c.id} href={`/inbox?conv=${c.id}`} className="flex items-start gap-2 rounded-md border border-border p-3 hover:bg-accent/40">
          <MessageSquare className="mt-0.5 h-4 w-4 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <Badge variant="outline" className="text-[10px] capitalize">{c.channel}</Badge>
              <span className="text-[10px] text-muted-foreground">{c.last_message_at ? formatRelativeTime(c.last_message_at) : ""}</span>
            </div>
            <div className="mt-1 truncate text-xs text-muted-foreground">{c.last_message_preview ?? "—"}</div>
          </div>
        </a>
      ))}
    </div>
  );
}

function Reminders({ reminders }: { reminders: any[] }) {
  if (reminders.length === 0) return <div className="mt-6 text-center text-sm text-muted-foreground">No reminders scheduled.</div>;
  return (
    <div className="mt-4 space-y-2">
      {reminders.map((r) => {
        const overdue = r.status === "pending" && new Date(r.due_at).getTime() < Date.now();
        return (
          <div key={r.id} className="flex items-start gap-2 rounded-md border border-border p-3">
            <Bell className={cn("mt-0.5 h-4 w-4", overdue ? "text-destructive" : "text-muted-foreground")} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-medium">{r.title}</div>
                <Badge variant={r.status === "pending" ? "outline" : "secondary"} className="text-[10px] capitalize">{r.status}</Badge>
              </div>
              {r.note && <div className="mt-0.5 text-xs text-muted-foreground">{r.note}</div>}
              <div className="mt-0.5 text-[10px] text-muted-foreground">Due {formatRelativeTime(r.due_at)}{overdue && " (overdue)"}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
