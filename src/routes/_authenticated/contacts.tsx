import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { supabase } from "@/integrations/supabase/client";
import { listContacts, updateContact, getContactDetail, quickContactAction, setFollowupsEnabled } from "@/lib/contacts.functions";
import { createLead, getLeadAnalytics, listAssignableAgents } from "@/lib/leads.functions";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { RealtimeStatus } from "@/components/realtime-status";
import { LeadSourceBadge, LEAD_SOURCE_OPTIONS } from "@/components/lead-source-badge";
import { initials, formatRelativeTime } from "@/lib/format";
import { toast } from "sonner";
import { Filter, X, CheckCircle2, Flame, CalendarClock, Phone, Mail, MessageSquare, Activity, Bell, Download, Upload, Loader2, History, Plus, Users as UsersIcon, Target, Calendar as CalendarIcon, TrendingUp, BellOff, BellRing, PauseCircle } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { STAGES, normalizeStage } from "@/lib/stages";
import { ClientDetailsForm } from "@/components/client-details-form";
import { exportContactsCsv, importContactsCsv } from "@/lib/exports.functions";
import { downloadCsv } from "@/lib/csv-download";
import { SavedViewsMenu } from "@/components/saved-views-menu";
import { ContactTimelineSheet } from "@/components/contact-timeline-sheet";
import { useThrottledInvalidate } from "@/lib/use-throttled-invalidate";

const opts = queryOptions({ queryKey: ["contacts"], queryFn: () => listContacts() });
const analyticsOpts = queryOptions({ queryKey: ["lead-analytics"], queryFn: () => getLeadAnalytics() });
const agentsOpts = queryOptions({ queryKey: ["assignable-agents"], queryFn: () => listAssignableAgents() });

export const Route = createFileRoute("/_authenticated/contacts")({
  head: () => ({ meta: [{ title: "Leads & Contacts — SML Solutions" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(opts),
  component: ContactsPage,
});


const QUAL_COLORS: Record<string, string> = {
  new: "bg-muted text-muted-foreground", qualified: "bg-success/15 text-success",
  unqualified: "bg-destructive/15 text-destructive", customer: "bg-primary/15 text-primary",
};

const QUALS = ["new", "qualified", "unqualified", "customer"] as const;
const FOLLOWUPS = ["none", "scheduled", "in_progress", "completed", "stopped"] as const;
type ScoreBucket = "all" | "hot" | "warm" | "cold";

const CAPTURED_LEAD_FIELDS = [
  ["full_name", "Full name"],
  ["phone", "Phone"],
  ["email", "Email"],
  ["property_address", "Property address"],
  ["project_type", "Project type"],
  ["budget", "Budget"],
  ["preferred_start_date", "Preferred start date"],
] as const;

function capturedLeadValue(contact: any, key: (typeof CAPTURED_LEAD_FIELDS)[number][0]) {
  const lead = contact.lead_data ?? {};
  const value = {
    full_name: lead.full_name ?? lead.name ?? contact.name,
    phone: contact.phone ?? lead.phone,
    email: contact.email ?? lead.email,
    property_address: lead.property_address ?? lead.address,
    project_type: lead.project_type ?? contact.service_interest,
    budget: lead.budget,
    preferred_start_date: lead.preferred_start_date ?? lead.start_date,
  }[key];
  return value && String(value).trim() ? String(value).trim() : null;
}

function ContactsPage() {
  const { data } = useSuspenseQuery(opts);
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [qualFilter, setQualFilter] = useState<string[]>([]);
  const [stageFilter, setStageFilter] = useState<string[]>([]);
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [scoreBucket, setScoreBucket] = useState<ScoreBucket>("all");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [serviceFilter, setServiceFilter] = useState<string>("all");
  const [agentFilter, setAgentFilter] = useState<string>("all");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [timelineId, setTimelineId] = useState<string | null>(null);
  const [rtConnected, setRtConnected] = useState(true);
  const [addOpen, setAddOpen] = useState(false);

  const analyticsQuery = useQuery(analyticsOpts);
  const agentsQuery = useQuery(agentsOpts);

  const invalidateContacts = useThrottledInvalidate(qc, ["contacts"], 1200);

  // Realtime: contacts + lead_activities + lead_reminders (throttled to prevent storms)
  useEffect(() => {
    const ch = supabase.channel(`contacts-rt-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "contacts" }, () => {
        invalidateContacts();
        qc.invalidateQueries({ queryKey: ["lead-analytics"] });
      })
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
    const onFocus = () => invalidateContacts();
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    return () => {
      supabase.removeChannel(ch);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
    };
  }, [qc, invalidateContacts]);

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

  const allServices = useMemo(() => {
    const s = new Set<string>();
    for (const c of data.contacts) if (c.service_interest) s.add(c.service_interest);
    return Array.from(s).sort();
  }, [data.contacts]);

  const toggle = (arr: string[], set: (v: string[]) => void, v: string) =>
    set(arr.includes(v) ? arr.filter(x => x !== v) : [...arr, v]);

  const filtered = useMemo(() => data.contacts.filter((c: any) => {
    const text = [c.name, c.phone, c.email, c.company_name, c.service_interest, c.campaign_name, ...(c.tags ?? [])].filter(Boolean).join(" ").toLowerCase();
    if (q && !text.includes(q.toLowerCase())) return false;
    if (qualFilter.length && !qualFilter.includes(c.qualification ?? "new")) return false;
    if (stageFilter.length && !stageFilter.includes(c.lead_stage ?? "new")) return false;
    if (tagFilter.length && !tagFilter.every(t => (c.tags ?? []).includes(t))) return false;
    if (sourceFilter !== "all" && (c.lead_source ?? "") !== sourceFilter) return false;
    if (serviceFilter !== "all" && (c.service_interest ?? "") !== serviceFilter) return false;
    if (agentFilter !== "all") {
      if (agentFilter === "unassigned" && c.assigned_agent) return false;
      if (agentFilter !== "unassigned" && c.assigned_agent !== agentFilter) return false;
    }
    if (dateFrom && new Date(c.lead_source_at || c.created_at) < new Date(dateFrom)) return false;
    if (dateTo && new Date(c.lead_source_at || c.created_at) > new Date(dateTo + "T23:59:59")) return false;
    const score = c.lead_score ?? 0;
    if (scoreBucket === "hot" && score < 70) return false;
    if (scoreBucket === "warm" && (score < 40 || score >= 70)) return false;
    if (scoreBucket === "cold" && score >= 40) return false;
    return true;
  }), [data.contacts, q, qualFilter, stageFilter, tagFilter, sourceFilter, serviceFilter, agentFilter, dateFrom, dateTo, scoreBucket]);

  const activeCount = (q.trim() ? 1 : 0) + qualFilter.length + stageFilter.length + tagFilter.length + (scoreBucket !== "all" ? 1 : 0) + (sourceFilter !== "all" ? 1 : 0) + (serviceFilter !== "all" ? 1 : 0) + (agentFilter !== "all" ? 1 : 0) + (dateFrom ? 1 : 0) + (dateTo ? 1 : 0);
  const clearAll = () => { setQ(""); setQualFilter([]); setStageFilter([]); setTagFilter([]); setScoreBucket("all"); setSourceFilter("all"); setServiceFilter("all"); setAgentFilter("all"); setDateFrom(""); setDateTo(""); };


  const exportFn = useServerFn(exportContactsCsv);
  const importFn = useServerFn(importContactsCsv);
  const [busy, setBusy] = useState<"export" | "import" | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const onExport = async () => {
    setBusy("export");
    try {
      const r = await exportFn();
      downloadCsv(r.csv, r.filename);
      toast.success(`Exported ${r.count} contacts`);
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(null); }
  };

  const onImport = async (file: File) => {
    if (file.size > 2_000_000) return toast.error("CSV too large (2 MB max)");
    setBusy("import");
    try {
      const csv = await file.text();
      const r = await importFn({ data: { csv } });
      toast.success(`Imported ${r.inserted} new, updated ${r.updated}${r.errors.length ? ` · ${r.errors.length} errors` : ""}`);
      if (r.errors.length) console.warn("Import errors:", r.errors);
      qc.invalidateQueries({ queryKey: ["contacts"] });
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(null); if (fileRef.current) fileRef.current.value = ""; }
  };

  const agents = agentsQuery.data?.agents ?? [];
  const analytics = analyticsQuery.data;

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-6 py-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-2xl font-semibold">Leads &amp; Contacts</h1>
            <RealtimeStatus connected={rtConnected} />
          </div>
          <p className="text-sm text-muted-foreground">{filtered.length} of {data.contacts.length} leads</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input placeholder="Search name, phone, company, tag..." value={q} onChange={(e) => setQ(e.target.value)} className="w-64" />
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && onImport(e.target.files[0])}
          />
          <Button variant="outline" size="sm" className="gap-2" onClick={() => fileRef.current?.click()} disabled={busy !== null}>
            {busy === "import" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} Import
          </Button>
          <Button variant="outline" size="sm" className="gap-2" onClick={onExport} disabled={busy !== null}>
            {busy === "export" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Export
          </Button>
          <BulkFollowupButton filteredIds={filtered.map((c: any) => c.id)} total={data.contacts.length} onDone={() => qc.invalidateQueries({ queryKey: ["contacts"] })} />
          <SavedViewsMenu
            scope="contacts"
            currentFilters={{ q, qualFilter, stageFilter, tagFilter, scoreBucket, sourceFilter, serviceFilter, agentFilter, dateFrom, dateTo }}
            onApply={(f) => {
              if (typeof f.q === "string") setQ(f.q);
              if (Array.isArray(f.qualFilter)) setQualFilter(f.qualFilter);
              if (Array.isArray(f.stageFilter)) setStageFilter(f.stageFilter);
              if (Array.isArray(f.tagFilter)) setTagFilter(f.tagFilter);
              if (f.scoreBucket) setScoreBucket(f.scoreBucket as ScoreBucket);
              if (typeof f.sourceFilter === "string") setSourceFilter(f.sourceFilter);
              if (typeof f.serviceFilter === "string") setServiceFilter(f.serviceFilter);
              if (typeof f.agentFilter === "string") setAgentFilter(f.agentFilter);
              if (typeof f.dateFrom === "string") setDateFrom(f.dateFrom);
              if (typeof f.dateTo === "string") setDateTo(f.dateTo);
            }}
          />
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="gap-2">
                <Filter className="h-4 w-4" /> Filters
                {activeCount > 0 && <Badge className="ml-1 h-5 px-1.5">{activeCount}</Badge>}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-96 space-y-4 max-h-[80vh] overflow-y-auto">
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
              <FilterGroup label="Lead source">
                <Select value={sourceFilter} onValueChange={setSourceFilter}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All sources</SelectItem>
                    {LEAD_SOURCE_OPTIONS.map(s => <SelectItem key={s} value={s} className="capitalize">{s.replace(/_/g," ")}</SelectItem>)}
                    {allSources.filter(s => !LEAD_SOURCE_OPTIONS.includes(s)).map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                  </SelectContent>
                </Select>
              </FilterGroup>
              {allServices.length > 0 && (
                <FilterGroup label="Service interested">
                  <Select value={serviceFilter} onValueChange={setServiceFilter}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All services</SelectItem>
                      {allServices.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </FilterGroup>
              )}
              <FilterGroup label="Assigned agent">
                <Select value={agentFilter} onValueChange={setAgentFilter}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All agents</SelectItem>
                    <SelectItem value="unassigned">Unassigned</SelectItem>
                    {agents.map((a: any) => <SelectItem key={a.id} value={a.id}>{a.name}{a.is_owner ? " (you)" : ""}</SelectItem>)}
                  </SelectContent>
                </Select>
              </FilterGroup>
              <FilterGroup label="Inquiry date range">
                <div className="flex gap-2">
                  <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="text-xs" />
                  <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="text-xs" />
                </div>
              </FilterGroup>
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
          <Button size="sm" className="gap-2 gradient-brand border-0 text-white" onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4" /> Add Lead
          </Button>
        </div>
      </header>

      {analytics && (
        <div className="grid grid-cols-2 gap-3 border-b border-border bg-muted/30 px-6 py-4 md:grid-cols-3 lg:grid-cols-6">
          <StatCard icon={UsersIcon} label="Total Leads" value={analytics.total} />
          <StatCard icon={Flame} label="Qualified" value={analytics.qualified} accent="text-amber-600" />
          <StatCard icon={TrendingUp} label="Conversion" value={`${analytics.conversionRate}%`} accent="text-emerald-600" />
          <StatCard icon={CheckCircle2} label="Won" value={analytics.won} accent="text-emerald-600" />
          <StatCard icon={CalendarIcon} label="Appts (30d)" value={analytics.appointmentsBooked} />
          <StatCard icon={Target} label="Sources" value={Object.keys(analytics.bySource).length} />
        </div>
      )}

      <div className="flex-1 min-h-0 p-4 sm:p-6">
        <VirtualContactTable rows={filtered} hasHiddenRows={filtered.length === 0 && data.contacts.length > 0} onClearFilters={clearAll} onOpen={setActiveId} onTimeline={setTimelineId} />
      </div>
      <AddLeadDialog open={addOpen} onOpenChange={setAddOpen} agents={agents} onCreated={async () => {
        clearAll();
        await Promise.all([
          qc.refetchQueries({ queryKey: ["contacts"] }),
          qc.refetchQueries({ queryKey: ["lead-analytics"] }),
        ]);
      }} />

      {activeId && <ContactDetailSheet id={activeId} onClose={() => setActiveId(null)} />}

      <ContactTimelineSheet
        contactId={timelineId ?? ""}
        open={!!timelineId}
        onOpenChange={(o) => !o && setTimelineId(null)}
      />
    </div>
  );
}

// Virtualized contact list — handles thousands of rows efficiently.
// Falls back to stacked cards on mobile.
const COLS = "minmax(180px,2fr) 110px 80px 120px 140px 140px 80px";

function VirtualContactTable({ rows, hasHiddenRows, onClearFilters, onOpen, onTimeline }: { rows: any[]; hasHiddenRows: boolean; onClearFilters: () => void; onOpen: (id: string) => void; onTimeline: (id: string) => void }) {
  const parentRef = useRef<HTMLDivElement>(null);
  const isDesktop = !useIsMobile();
  const virt = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => (isDesktop ? 60 : 96),
    overscan: 8,
  });

  if (rows.length === 0) {
    return (
      <div className="grid h-full place-items-center rounded-lg border border-border bg-card p-12 text-center text-muted-foreground">
        <div className="space-y-3">
          <div>No leads match current search or filters.</div>
          {hasHiddenRows && <Button variant="outline" size="sm" onClick={onClearFilters}>Show all leads</Button>}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-lg border border-border bg-card">
      {/* Desktop header */}
      <div
        className="hidden border-b border-border bg-secondary/60 px-4 py-3 text-left text-xs uppercase text-muted-foreground md:grid"
        style={{ gridTemplateColumns: COLS, gap: "0.75rem" }}
      >
        <div>Contact</div><div>Stage</div><div>Score</div><div>Source</div><div>Service</div><div>Next Follow-up</div><div />
      </div>
      <div ref={parentRef} className="scrollbar-thin flex-1 overflow-auto">
        <div style={{ height: virt.getTotalSize(), width: "100%", position: "relative" }}>
          {virt.getVirtualItems().map((vRow) => {
            const c = rows[vRow.index];
            const score = c.lead_score ?? 0;
            const scoreColor = score >= 70 ? "text-destructive font-semibold" : score >= 40 ? "text-amber-600" : "text-muted-foreground";
            const overdue = c.next_followup_at && new Date(c.next_followup_at).getTime() < Date.now();
            return (
              <div
                key={c.id}
                onClick={() => onOpen(c.id)}
                className="absolute inset-x-0 cursor-pointer border-b border-border/60 px-4 py-3 text-sm hover:bg-accent/30"
                style={{ top: 0, transform: `translateY(${vRow.start}px)`, height: vRow.size }}
              >
                {/* Mobile card layout */}
                <div className="flex items-center gap-3 md:hidden">
                  <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold uppercase text-primary">{initials(c.name, c.phone)}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="truncate font-medium">{c.name ?? c.phone}</div>
                      <span className={cn("tabular-nums text-xs", scoreColor)}>{score >= 70 && <Flame className="mr-0.5 inline h-3 w-3" />}{score}</span>
                    </div>
                    <div className="truncate font-mono text-[11px] text-muted-foreground">{c.phone}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <Badge variant="outline" className="text-[10px] capitalize">{normalizeStage(c.lead_stage).replace(/_/g, " ")}</Badge>
                      <LeadSourceBadge source={c.lead_source} />
                      {c.next_followup_at && (
                        <span className={cn("text-[10px]", overdue ? "font-medium text-destructive" : "text-muted-foreground")}>
                          ⏱ {formatRelativeTime(c.next_followup_at)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                {/* Desktop row */}
                <div className="hidden items-center md:grid" style={{ gridTemplateColumns: COLS, gap: "0.75rem" }}>
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold uppercase text-primary">{initials(c.name, c.phone)}</div>
                    <div className="min-w-0">
                      <div className="truncate font-medium">{c.name ?? "—"}</div>
                      <div className="truncate font-mono text-xs text-muted-foreground">{c.phone}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5"><Badge variant="outline" className="text-[10px] capitalize">{normalizeStage(c.lead_stage).replace(/_/g, " ")}</Badge>{c.followups_enabled === false && <PauseCircle className="h-3 w-3 text-muted-foreground" aria-label="Follow-ups paused" />}</div>
                  <div className={cn("tabular-nums", scoreColor)}>{score >= 70 && <Flame className="mr-1 inline h-3 w-3" />}{score}</div>
                  <div className="truncate text-xs"><LeadSourceBadge source={c.lead_source} /></div>
                  <div className="truncate text-xs">{c.service_interest ?? <span className="text-muted-foreground">—</span>}</div>
                  <div className="text-xs">
                    {c.next_followup_at
                      ? <span className={overdue ? "font-medium text-destructive" : ""}>{formatRelativeTime(c.next_followup_at)}</span>
                      : <span className="text-muted-foreground">—</span>}
                  </div>
                  <div className="text-right flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                    <Button size="sm" variant="ghost" onClick={() => onTimeline(c.id)} title="Timeline"><History className="h-3.5 w-3.5" /></Button>
                    <Button size="sm" variant="ghost" onClick={() => onOpen(c.id)}>Open</Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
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

      <QuickActions contactId={contact.id} followupsEnabled={contact.followups_enabled !== false} />

      <Tabs defaultValue="details" className="mt-4">
        <TabsList className="flex h-auto w-full flex-wrap">
          <TabsTrigger value="details">Details</TabsTrigger>
          <TabsTrigger value="company">Company &amp; more</TabsTrigger>
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
          <TabsTrigger value="convos">Chats ({conversations.length})</TabsTrigger>
          <TabsTrigger value="reminders">Reminders ({reminders.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="details"><CapturedLeadFields contact={contact} /><EditContactForm contact={contact} /></TabsContent>
        <TabsContent value="company"><ClientDetailsForm contact={contact} /></TabsContent>
        <TabsContent value="timeline"><Timeline activities={activities} /></TabsContent>
        <TabsContent value="convos"><Conversations convos={conversations} /></TabsContent>
        <TabsContent value="reminders"><Reminders reminders={reminders} /></TabsContent>
      </Tabs>
    </>
  );
}

function QuickActions({ contactId, followupsEnabled }: { contactId: string; followupsEnabled: boolean }) {
  const fn = useServerFn(quickContactAction);
  const toggleFn = useServerFn(setFollowupsEnabled);
  const qc = useQueryClient();
  const run = async (action: any, followup_hours?: number, label?: string) => {
    try {
      await fn({ data: { contact_id: contactId, action, followup_hours } });
      qc.invalidateQueries({ queryKey: ["contact-detail", contactId] });
      qc.invalidateQueries({ queryKey: ["contacts"] });
      toast.success(label || "Updated");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
  };
  const toggleFollowups = async () => {
    try {
      await toggleFn({ data: { contact_ids: [contactId], enabled: !followupsEnabled } });
      qc.invalidateQueries({ queryKey: ["contact-detail", contactId] });
      qc.invalidateQueries({ queryKey: ["contacts"] });
      toast.success(followupsEnabled ? "Follow-ups paused" : "Follow-ups resumed");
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
      <Button size="sm" variant={followupsEnabled ? "outline" : "secondary"} className="gap-1" onClick={toggleFollowups} title={followupsEnabled ? "Pause automated follow-ups for this lead" : "Resume automated follow-ups"}>
        {followupsEnabled ? <><BellOff className="h-3.5 w-3.5" />Pause follow-ups</> : <><BellRing className="h-3.5 w-3.5" />Resume follow-ups</>}
      </Button>
      <Button size="sm" variant="ghost" className="ml-auto text-destructive" onClick={() => run("mark_lost", undefined, "Marked lost")}>Lost</Button>
    </div>
  );
}

function BulkFollowupButton({ filteredIds, total, onDone }: { filteredIds: string[]; total: number; onDone: () => void }) {
  const fn = useServerFn(setFollowupsEnabled);
  const [busy, setBusy] = useState(false);
  const run = async (enabled: boolean) => {
    if (!filteredIds.length) { toast.info("No leads in current view"); return; }
    const label = enabled ? "resume" : "pause";
    if (!confirm(`${enabled ? "Resume" : "Pause"} automated follow-ups for ${filteredIds.length} lead${filteredIds.length > 1 ? "s" : ""} in current view?`)) return;
    setBusy(true);
    try {
      const r = await fn({ data: { contact_ids: filteredIds, enabled } });
      toast.success(`Follow-ups ${enabled ? "resumed" : "paused"} for ${r.updated} lead${r.updated > 1 ? "s" : ""}`);
      onDone();
    } catch (e) { toast.error(e instanceof Error ? e.message : `Failed to ${label}`); }
    finally { setBusy(false); }
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2" disabled={busy || total === 0}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellOff className="h-4 w-4" />} Bulk follow-ups
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 p-2">
        <div className="mb-2 px-2 pt-1 text-xs text-muted-foreground">Applies to {filteredIds.length} filtered lead{filteredIds.length === 1 ? "" : "s"}</div>
        <Button size="sm" variant="ghost" className="w-full justify-start gap-2" onClick={() => run(false)}><BellOff className="h-3.5 w-3.5" />Pause follow-ups</Button>
        <Button size="sm" variant="ghost" className="w-full justify-start gap-2" onClick={() => run(true)}><BellRing className="h-3.5 w-3.5" />Resume follow-ups</Button>
      </PopoverContent>
    </Popover>
  );
}

function CapturedLeadFields({ contact }: { contact: any }) {
  // Name, phone and email are in the form below; show this only when chat captured more.
  if (!CAPTURED_LEAD_FIELDS.slice(3).some(([key]) => capturedLeadValue(contact, key))) return null;
  return (
    <div className="mt-4 rounded-lg border border-border bg-card p-3">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <div className="text-sm font-medium">Captured lead fields</div>
          <div className="text-xs text-muted-foreground">Persisted from WhatsApp conversation memory</div>
        </div>
        <Badge variant={CAPTURED_LEAD_FIELDS.every(([key]) => capturedLeadValue(contact, key)) ? "default" : "outline"} className="text-[10px]">
          {CAPTURED_LEAD_FIELDS.filter(([key]) => capturedLeadValue(contact, key)).length}/{CAPTURED_LEAD_FIELDS.length}
        </Badge>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {CAPTURED_LEAD_FIELDS.map(([key, label]) => {
          const value = capturedLeadValue(contact, key);
          return (
            <div key={key} className="rounded-md border border-border/70 bg-background px-3 py-2">
              <div className="text-[10px] uppercase text-muted-foreground">{label}</div>
              <div className="mt-1 min-h-5 break-words text-sm">{value ?? <span className="text-muted-foreground">Not captured</span>}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function EditContactForm({ contact }: { contact: any }) {
  const [name, setName] = useState(contact.name ?? "");
  const [email, setEmail] = useState(contact.email ?? "");
  const [qualification, setQ] = useState(contact.qualification ?? "new");
  const [stage, setStage] = useState<string>(normalizeStage(contact.lead_stage));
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
            <SelectContent>{STAGES.map(o => <SelectItem key={o} value={o} className="capitalize">{o.replace(/_/g, " ")}</SelectItem>)}</SelectContent>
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
          <SelectContent>{FOLLOWUPS.map(o => <SelectItem key={o} value={o} className="capitalize">{o.replace(/_/g, " ")}</SelectItem>)}</SelectContent>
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

function StatCard({ icon: Icon, label, value, accent }: { icon: any; label: string; value: number | string; accent?: string }) {
  return (
    <Card className="border-border/60">
      <CardContent className="flex items-center gap-3 p-3">
        <div className="grid h-9 w-9 place-items-center rounded-md bg-primary/10 text-primary">
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
          <div className={cn("text-lg font-semibold tabular-nums", accent)}>{value}</div>
        </div>
      </CardContent>
    </Card>
  );
}

function AddLeadDialog({ open, onOpenChange, agents, onCreated }: { open: boolean; onOpenChange: (v: boolean) => void; agents: any[]; onCreated: () => void | Promise<void> }) {
  const fn = useServerFn(createLead);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: "", phone: "", email: "", company_name: "", service_interest: "",
    lead_source: "manual", notes: "", tags: "", assigned_agent: "",
    lead_stage: "new", campaign_name: "",
    inquiry_at: new Date().toISOString().slice(0, 16),
  });
  const update = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    if (!form.name.trim() || !form.phone.trim()) return toast.error("Name and phone are required");
    setSaving(true);
    try {
      await fn({ data: {
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim() || undefined,
        company_name: form.company_name.trim() || undefined,
        service_interest: form.service_interest.trim() || undefined,
        lead_source: form.lead_source as any,
        lead_stage: form.lead_stage,
        notes: form.notes || undefined,
        tags: form.tags.split(",").map((t) => t.trim()).filter(Boolean),
        assigned_agent: form.assigned_agent || undefined,
        campaign_name: form.campaign_name || undefined,
        inquiry_at: form.inquiry_at ? new Date(form.inquiry_at).toISOString() : undefined,
      }});
      toast.success("Lead created");
      await onCreated();
      onOpenChange(false);
      setForm({ name: "", phone: "", email: "", company_name: "", service_interest: "", lead_source: "manual", notes: "", tags: "", assigned_agent: "", lead_stage: "new", campaign_name: "", inquiry_at: new Date().toISOString().slice(0, 16) });
    } catch (e) { toast.error((e as Error).message); }
    finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add New Lead</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Label>Full Name *</Label><Input value={form.name} onChange={(e) => update("name", e.target.value)} placeholder="Jane Doe" /></div>
          <div><Label>Phone Number *</Label><Input value={form.phone} onChange={(e) => update("phone", e.target.value)} placeholder="+971..." /></div>
          <div><Label>Email Address</Label><Input type="email" value={form.email} onChange={(e) => update("email", e.target.value)} /></div>
          <div><Label>Company Name</Label><Input value={form.company_name} onChange={(e) => update("company_name", e.target.value)} /></div>
          <div><Label>Service Interested In</Label><Input value={form.service_interest} onChange={(e) => update("service_interest", e.target.value)} /></div>
          <div>
            <Label>Lead Source</Label>
            <Select value={form.lead_source} onValueChange={(v) => update("lead_source", v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {LEAD_SOURCE_OPTIONS.map((s) => <SelectItem key={s} value={s} className="capitalize">{s.replace(/_/g, " ")}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Status</Label>
            <Select value={form.lead_stage} onValueChange={(v) => update("lead_stage", v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {STAGES.map((s) => <SelectItem key={s} value={s} className="capitalize">{s.replace(/_/g, " ")}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div><Label>Inquiry Date &amp; Time</Label><Input type="datetime-local" value={form.inquiry_at} onChange={(e) => update("inquiry_at", e.target.value)} /></div>
          <div>
            <Label>Assigned Agent</Label>
            <Select value={form.assigned_agent || "none"} onValueChange={(v) => update("assigned_agent", v === "none" ? "" : v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Unassigned</SelectItem>
                {agents.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}{a.is_owner ? " (you)" : ""}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="sm:col-span-2"><Label>Tags (comma separated)</Label><Input value={form.tags} onChange={(e) => update("tags", e.target.value)} placeholder="vip, hot, dubai" /></div>
          <div className="sm:col-span-2"><Label>Notes</Label><Textarea rows={3} value={form.notes} onChange={(e) => update("notes", e.target.value)} /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={saving} className="gradient-brand border-0 text-white">{saving ? "Creating…" : "Create Lead"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

