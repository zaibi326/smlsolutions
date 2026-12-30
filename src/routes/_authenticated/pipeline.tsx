import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { listPipeline, updateContactStage, updateContactCrm } from "@/lib/crm.functions";
import { STAGES, normalizeStage } from "@/lib/stages";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RealtimeStatus } from "@/components/realtime-status";
import { useIsMobile } from "@/hooks/use-mobile";
import { initials } from "@/lib/format";
import { ChannelBadge } from "@/components/channel-badge";
import { ContactTimelineSheet } from "@/components/contact-timeline-sheet";
import { toast } from "sonner";
import { GripVertical, Search, Flame, Download, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { exportPipelineCsv } from "@/lib/exports.functions";
import { downloadCsv } from "@/lib/csv-download";

const opts = queryOptions({ queryKey: ["pipeline"], queryFn: () => listPipeline() });

export const Route = createFileRoute("/_authenticated/pipeline")({
  head: () => ({ meta: [{ title: "Pipeline — SML Solutions" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(opts),
  component: PipelinePage,
});

const STAGE_META: Record<string, { label: string; color: string; accent: string }> = {
  new: { label: "New", color: "bg-muted text-muted-foreground", accent: "border-t-muted-foreground/40" },
  contacted: { label: "Contacted", color: "bg-blue-500/15 text-blue-600", accent: "border-t-blue-500" },
  qualified: { label: "Qualified", color: "bg-emerald-500/15 text-emerald-600", accent: "border-t-emerald-500" },
  appointment_scheduled: { label: "Appointment", color: "bg-cyan-500/15 text-cyan-600", accent: "border-t-cyan-500" },
  proposal: { label: "Proposal", color: "bg-amber-500/15 text-amber-600", accent: "border-t-amber-500" },
  proposal_sent: { label: "Proposal Sent", color: "bg-amber-500/15 text-amber-600", accent: "border-t-amber-500" },
  invoice_sent: { label: "Invoice Sent", color: "bg-orange-500/15 text-orange-600", accent: "border-t-orange-500" },
  deposit_paid: { label: "Deposit Paid", color: "bg-lime-500/15 text-lime-600", accent: "border-t-lime-500" },
  project_active: { label: "Project Active", color: "bg-indigo-500/15 text-indigo-600", accent: "border-t-indigo-500" },
  won: { label: "Won", color: "bg-primary/15 text-primary", accent: "border-t-primary" },
  lost: { label: "Lost", color: "bg-destructive/15 text-destructive", accent: "border-t-destructive" },
};

function PipelineExportButton() {
  const exportFn = useServerFn(exportPipelineCsv);
  const [busy, setBusy] = useState(false);
  const onClick = async () => {
    setBusy(true);
    try {
      const r = await exportFn();
      downloadCsv(r.csv, r.filename);
      toast.success(`Exported ${r.count} leads`);
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <Button variant="outline" size="sm" className="gap-1" onClick={onClick} disabled={busy}>
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Export
    </Button>
  );
}

function PipelinePage() {
  const { data } = useSuspenseQuery(opts);
  const qc = useQueryClient();
  const moveFn = useServerFn(updateContactStage);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [hotOnly, setHotOnly] = useState(false);
  const [rtConnected, setRtConnected] = useState(true);
  const isMobile = useIsMobile();
  const [mobileStage, setMobileStage] = useState<string>("new");

  useEffect(() => {
    const ch = supabase
      .channel(`pipeline-rt-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "contacts" },
        () => qc.invalidateQueries({ queryKey: ["pipeline"] }))
      .subscribe((status) => {
        if (status === "SUBSCRIBED") setRtConnected(true);
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") setRtConnected(false);
      });
    const onFocus = () => qc.invalidateQueries({ queryKey: ["pipeline"] });
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    return () => {
      supabase.removeChannel(ch);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
    };
  }, [qc]);

  const filtered = useMemo(() => data.contacts.filter((c: any) => {
    if (hotOnly && (c.lead_score ?? 0) < 70) return false;
    if (!q) return true;
    const text = [c.name, c.phone, c.email, ...(c.tags ?? [])].filter(Boolean).join(" ").toLowerCase();
    return text.includes(q.toLowerCase());
  }), [data.contacts, q, hotOnly]);

  const grouped = useMemo(() => STAGES.reduce((acc, s) => {
    acc[s] = filtered.filter((c: any) => normalizeStage(c.lead_stage) === s);
    return acc;
  }, {} as Record<string, any[]>), [filtered]);

  const onDrop = async (stage: string) => {
    setOverStage(null);
    if (!draggingId) return;
    const id = draggingId;
    setDraggingId(null);
    const current = data.contacts.find((c: any) => c.id === id);
    if (current?.lead_stage === stage) return;
    try {
      qc.setQueryData(["pipeline"], (old: any) => ({
        contacts: (old?.contacts ?? []).map((c: any) => c.id === id ? { ...c, lead_stage: stage } : c),
      }));
      await moveFn({ data: { id, lead_stage: stage as any } });
      toast.success(`Moved to ${STAGE_META[stage].label}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Move failed");
      qc.invalidateQueries({ queryKey: ["pipeline"] });
    }
  };

  const moveFromMobile = async (id: string, stage: string) => {
    const current = data.contacts.find((c: any) => c.id === id);
    if (current?.lead_stage === stage) return;
    try {
      qc.setQueryData(["pipeline"], (old: any) => ({
        contacts: (old?.contacts ?? []).map((c: any) => c.id === id ? { ...c, lead_stage: stage } : c),
      }));
      await moveFn({ data: { id, lead_stage: stage as any } });
      toast.success(`Moved to ${STAGE_META[stage].label}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Move failed");
      qc.invalidateQueries({ queryKey: ["pipeline"] });
    }
  };

  const totalValue = filtered.filter((c: any) => c.lead_stage !== "lost" && c.lead_stage !== "won")
    .reduce((s: number, c: any) => s + (Number(c.deal_value) || 0), 0);
  const wonValue = filtered.filter((c: any) => c.lead_stage === "won")
    .reduce((s: number, c: any) => s + (Number(c.deal_value) || 0), 0);

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-4 py-4 sm:px-6">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-2xl font-semibold">Sales Pipeline</h1>
            <RealtimeStatus connected={rtConnected} />
          </div>
          <p className="text-sm text-muted-foreground">
            <span className="hidden sm:inline">Drag leads between stages · </span>
            {filtered.length} of {data.contacts.length}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Search leads..." value={q} onChange={(e) => setQ(e.target.value)} className="h-9 w-44 pl-8 sm:w-56" />
          </div>
          <Button variant={hotOnly ? "default" : "outline"} size="sm" onClick={() => setHotOnly(v => !v)} className="gap-1">
            <Flame className="h-3.5 w-3.5" /> Hot
          </Button>
          <PipelineExportButton />

          <div className="flex gap-5 text-sm">
            <div><div className="text-xs text-muted-foreground">Pipeline</div><div className="font-semibold">${totalValue.toLocaleString()}</div></div>
            <div><div className="text-xs text-muted-foreground">Won</div><div className="font-semibold text-primary">${wonValue.toLocaleString()}</div></div>
          </div>
        </div>
      </header>

      {isMobile ? (
        // Mobile: stage selector + stacked list of leads in that stage
        <div className="flex-1 min-h-0 flex flex-col p-3">
          <div className="scrollbar-thin mb-3 flex gap-1.5 overflow-x-auto">
            {STAGES.map((stage) => {
              const active = mobileStage === stage;
              return (
                <button
                  key={stage}
                  onClick={() => setMobileStage(stage)}
                  className={cn(
                    "shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition",
                    active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground"
                  )}
                >
                  {STAGE_META[stage].label}
                  <span className="ml-1 opacity-70">{grouped[stage].length}</span>
                </button>
              );
            })}
          </div>
          <div className="scrollbar-thin flex-1 space-y-2 overflow-y-auto rounded-lg border border-border bg-card p-2">
            {grouped[mobileStage].length === 0 && (
              <div className="py-12 text-center text-sm text-muted-foreground">No leads in {STAGE_META[mobileStage].label}</div>
            )}
            {grouped[mobileStage].map((c: any) => (
              <MobileLeadRow key={c.id} contact={c} onMove={(s) => moveFromMobile(c.id, s)} />
            ))}
          </div>
        </div>
      ) : (
        <div className="scrollbar-thin flex-1 overflow-auto p-4">
          <div className="flex gap-3 min-w-max">
            {STAGES.map((stage) => {
              const stageValue = grouped[stage].reduce((s: number, c: any) => s + (Number(c.deal_value) || 0), 0);
              const isOver = overStage === stage && draggingId !== null;
              return (
                <div
                  key={stage}
                  onDragOver={(e) => { e.preventDefault(); if (overStage !== stage) setOverStage(stage); }}
                  onDragLeave={() => setOverStage(o => o === stage ? null : o)}
                  onDrop={() => onDrop(stage)}
                  className={cn(
                    "w-72 shrink-0 rounded-lg border bg-card border-t-4 transition-all",
                    STAGE_META[stage].accent,
                    isOver ? "border-primary ring-2 ring-primary/30 bg-primary/5" : "border-border"
                  )}
                >
                  <div className="flex items-center justify-between border-b border-border p-3">
                    <div className="flex items-center gap-2">
                      <Badge className={STAGE_META[stage].color}>{STAGE_META[stage].label}</Badge>
                      <span className="text-xs text-muted-foreground">{grouped[stage].length}</span>
                    </div>
                    {stageValue > 0 && <span className="text-xs font-medium text-muted-foreground">${stageValue.toLocaleString()}</span>}
                  </div>
                  <div className="space-y-2 p-2 min-h-[200px]">
                    {grouped[stage].map((c: any) => (
                      <LeadCard key={c.id} contact={c} dragging={draggingId === c.id}
                        onDragStart={() => setDraggingId(c.id)}
                        onDragEnd={() => { setDraggingId(null); setOverStage(null); }} />
                    ))}
                    {grouped[stage].length === 0 && (
                      <div className={cn("py-8 text-center text-xs", isOver ? "text-primary font-medium" : "text-muted-foreground")}>
                        {isOver ? "Drop here" : "No leads"}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function MobileLeadRow({ contact, onMove }: { contact: any; onMove: (stage: string) => void }) {
  const score = contact.lead_score ?? 0;
  const isHot = score >= 70;
  const overdue = contact.next_followup_at && new Date(contact.next_followup_at) < new Date();
  return (
    <div className="rounded-md border border-border bg-background p-3">
      <div className="flex items-start gap-3">
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold uppercase text-primary">
          {initials(contact.name, contact.phone)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1 truncate text-sm font-medium">
            {isHot && <Flame className="h-3 w-3 shrink-0 text-destructive" />}
            <span className="truncate">{contact.name || contact.phone}</span>
          </div>
          <div className="truncate font-mono text-[11px] text-muted-foreground">{contact.phone}</div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            {Number(contact.deal_value) > 0 && <Badge variant="secondary" className="text-[10px]">${Number(contact.deal_value).toLocaleString()}</Badge>}
            <Badge variant="outline" className={cn("text-[10px]", isHot && "border-destructive/40 text-destructive")}>Score {score}</Badge>
            {contact.lead_priority === "vip" && <Badge variant="outline" className="text-[10px] border-violet-500 text-violet-600">★ VIP</Badge>}
            {contact.lead_source && <Badge variant="secondary" className="text-[10px] capitalize">{contact.lead_source}</Badge>}
            {overdue && <Badge className="bg-destructive/15 text-[10px] text-destructive">Overdue</Badge>}
          </div>
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <Label className="text-[10px] text-muted-foreground">Move to:</Label>
        <Select value={contact.lead_stage ?? "new"} onValueChange={onMove}>
          <SelectTrigger className="h-7 flex-1 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            {STAGES.map((s) => (
              <SelectItem key={s} value={s} className="text-xs">{STAGE_META[s].label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}

function LeadCard({ contact, dragging, onDragStart, onDragEnd }: { contact: any; dragging: boolean; onDragStart: () => void; onDragEnd: () => void }) {
  const [open, setOpen] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const overdue = contact.next_followup_at && new Date(contact.next_followup_at) < new Date();
  const score = contact.lead_score ?? 0;
  const isHot = score >= 70;
  return (
    <>
    <Sheet open={open} onOpenChange={setOpen}>
      <div
        draggable
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        className={cn(
          "cursor-grab rounded-md border bg-background p-3 text-sm shadow-soft transition-all hover:border-primary/40 active:cursor-grabbing",
          dragging ? "opacity-40 scale-95" : "opacity-100",
          isHot ? "border-destructive/40" : "border-border"
        )}
      >
        <div className="flex items-start gap-2">
          <GripVertical className="mt-0.5 h-3 w-3 text-muted-foreground" />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <div className="grid h-7 w-7 place-items-center rounded-full bg-primary/10 text-[10px] font-semibold uppercase text-primary">{initials(contact.name, contact.phone)}</div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1 truncate font-medium">
                  {isHot && <Flame className="h-3 w-3 text-destructive shrink-0" />}
                  <span className="truncate">{contact.name || contact.phone}</span>
                  <ChannelBadge channel={contact.channel} />
                </div>
                <div className="truncate text-[11px] text-muted-foreground">{contact.phone}</div>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1">
              {Number(contact.deal_value) > 0 && (
                <Badge variant="secondary" className="text-[10px]">${Number(contact.deal_value).toLocaleString()}</Badge>
              )}
              <Badge variant="outline" className={cn("text-[10px]", isHot && "border-destructive/40 text-destructive")}>Score {score}</Badge>
              {contact.lead_priority === "vip" && <Badge variant="outline" className="text-[10px] border-violet-500 text-violet-600">★ VIP</Badge>}
              {contact.lead_source && <Badge variant="secondary" className="text-[10px] capitalize">{contact.lead_source}</Badge>}
              {overdue && <Badge className="bg-destructive/15 text-[10px] text-destructive">Overdue</Badge>}
            </div>
            <div className="mt-2 flex gap-1">
              <SheetTrigger asChild>
                <Button variant="ghost" size="sm" className="h-6 flex-1 text-[11px]">Edit</Button>
              </SheetTrigger>
              <Button variant="ghost" size="sm" className="h-6 flex-1 text-[11px]" onClick={() => setTimelineOpen(true)}>Timeline</Button>
            </div>
          </div>
        </div>
      </div>
      <SheetContent className="w-full sm:max-w-md">
        <SheetHeader><SheetTitle>{contact.name || contact.phone}</SheetTitle></SheetHeader>
        <CrmEditor contact={contact} onClose={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
    <ContactTimelineSheet contactId={contact.id} open={timelineOpen} onOpenChange={setTimelineOpen} />
    </>
  );
}


function CrmEditor({ contact, onClose }: { contact: any; onClose: () => void }) {
  const [value, setValue] = useState(contact.deal_value ?? 0);
  const [score, setScore] = useState(contact.lead_score ?? 0);
  const [followup, setFollowup] = useState(contact.next_followup_at ? new Date(contact.next_followup_at).toISOString().slice(0, 16) : "");
  const fn = useServerFn(updateContactCrm);
  const qc = useQueryClient();
  const save = async () => {
    try {
      await fn({ data: {
        id: contact.id,
        deal_value: Number(value),
        lead_score: Number(score),
        next_followup_at: followup ? new Date(followup).toISOString() : null,
      }});
      qc.invalidateQueries({ queryKey: ["pipeline"] });
      toast.success("Saved");
      onClose();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Save failed"); }
  };
  return (
    <div className="mt-6 space-y-3">
      <div><Label>Deal value ($)</Label><Input type="number" value={value} onChange={(e) => setValue(Number(e.target.value))} /></div>
      <div><Label>Lead score (0–100)</Label><Input type="number" value={score} onChange={(e) => setScore(Number(e.target.value))} /></div>
      <div><Label>Next follow-up</Label><Input type="datetime-local" value={followup} onChange={(e) => setFollowup(e.target.value)} /></div>
      <Button onClick={save} className="w-full gradient-brand border-0 text-white">Save</Button>
    </div>
  );
}

