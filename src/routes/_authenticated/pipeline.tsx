import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { listPipeline, updateContactStage, updateContactCrm, STAGES } from "@/lib/crm.functions";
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
import { toast } from "sonner";
import { GripVertical, Search, Flame } from "lucide-react";
import { cn } from "@/lib/utils";

const opts = queryOptions({ queryKey: ["pipeline"], queryFn: () => listPipeline() });

export const Route = createFileRoute("/_authenticated/pipeline")({
  head: () => ({ meta: [{ title: "Pipeline — Inboxly" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(opts),
  component: PipelinePage,
});

const STAGE_META: Record<string, { label: string; color: string; accent: string }> = {
  new: { label: "New", color: "bg-muted text-muted-foreground", accent: "border-t-muted-foreground/40" },
  contacted: { label: "Contacted", color: "bg-blue-500/15 text-blue-600", accent: "border-t-blue-500" },
  qualified: { label: "Qualified", color: "bg-emerald-500/15 text-emerald-600", accent: "border-t-emerald-500" },
  proposal: { label: "Proposal", color: "bg-amber-500/15 text-amber-600", accent: "border-t-amber-500" },
  won: { label: "Won", color: "bg-primary/15 text-primary", accent: "border-t-primary" },
  lost: { label: "Lost", color: "bg-destructive/15 text-destructive", accent: "border-t-destructive" },
};

function PipelinePage() {
  const { data } = useSuspenseQuery(opts);
  const qc = useQueryClient();
  const moveFn = useServerFn(updateContactStage);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [hotOnly, setHotOnly] = useState(false);

  useEffect(() => {
    const ch = supabase
      .channel("pipeline-rt")
      .on("postgres_changes", { event: "*", schema: "public", table: "contacts" },
        () => qc.invalidateQueries({ queryKey: ["pipeline"] }))
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [qc]);

  const filtered = useMemo(() => data.contacts.filter((c: any) => {
    if (hotOnly && (c.lead_score ?? 0) < 70) return false;
    if (!q) return true;
    const text = [c.name, c.phone, c.email, ...(c.tags ?? [])].filter(Boolean).join(" ").toLowerCase();
    return text.includes(q.toLowerCase());
  }), [data.contacts, q, hotOnly]);

  const grouped = STAGES.reduce((acc, s) => {
    acc[s] = filtered.filter((c: any) => (c.lead_stage ?? "new") === s);
    return acc;
  }, {} as Record<string, any[]>);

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

  const totalValue = filtered.filter((c: any) => c.lead_stage !== "lost" && c.lead_stage !== "won")
    .reduce((s: number, c: any) => s + (Number(c.deal_value) || 0), 0);
  const wonValue = filtered.filter((c: any) => c.lead_stage === "won")
    .reduce((s: number, c: any) => s + (Number(c.deal_value) || 0), 0);

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-6 py-4">
        <div>
          <h1 className="font-display text-2xl font-semibold">Sales Pipeline</h1>
          <p className="text-sm text-muted-foreground">Drag leads between stages · {filtered.length} of {data.contacts.length}</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Search leads..." value={q} onChange={(e) => setQ(e.target.value)} className="h-9 w-56 pl-8" />
          </div>
          <Button variant={hotOnly ? "default" : "outline"} size="sm" onClick={() => setHotOnly(v => !v)} className="gap-1">
            <Flame className="h-3.5 w-3.5" /> Hot
          </Button>
          <div className="flex gap-5 text-sm">
            <div><div className="text-xs text-muted-foreground">Pipeline</div><div className="font-semibold">${totalValue.toLocaleString()}</div></div>
            <div><div className="text-xs text-muted-foreground">Won</div><div className="font-semibold text-primary">${wonValue.toLocaleString()}</div></div>
          </div>
        </div>
      </header>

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
    </div>
  );
}

function LeadCard({ contact, dragging, onDragStart, onDragEnd }: { contact: any; dragging: boolean; onDragStart: () => void; onDragEnd: () => void }) {
  const [open, setOpen] = useState(false);
  const overdue = contact.next_followup_at && new Date(contact.next_followup_at) < new Date();
  const score = contact.lead_score ?? 0;
  const isHot = score >= 70;
  return (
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
            <SheetTrigger asChild>
              <Button variant="ghost" size="sm" className="mt-2 h-6 w-full text-[11px]">Edit</Button>
            </SheetTrigger>
          </div>
        </div>
      </div>
      <SheetContent className="w-full sm:max-w-md">
        <SheetHeader><SheetTitle>{contact.name || contact.phone}</SheetTitle></SheetHeader>
        <CrmEditor contact={contact} onClose={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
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
