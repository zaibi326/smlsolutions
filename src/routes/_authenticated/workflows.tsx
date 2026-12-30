import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { listWorkflows, saveWorkflow, deleteWorkflow, toggleWorkflow, listWorkflowTemplates, installWorkflowTemplate } from "@/lib/workflows.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Trash2, Zap, ChevronRight, Activity, Play, Sparkles, Flame, Clock, CheckCircle2, Crown, Webhook, Check } from "lucide-react";
import { toast } from "sonner";

const opts = queryOptions({ queryKey: ["workflows"], queryFn: () => listWorkflows(), refetchInterval: 8000 });
const templatesOpts = queryOptions({ queryKey: ["workflow-templates"], queryFn: () => listWorkflowTemplates() });

const TEMPLATE_ICONS: Record<string, any> = { Sparkles, Flame, Clock, CheckCircle2, Crown, Webhook };
const CATEGORY_LABELS: Record<string, string> = {
  "lead-capture": "Lead capture",
  "follow-up": "Follow-up",
  qualification: "Qualification",
  alerts: "Alerts",
  ops: "Operations",
};

function TemplatesGallery() {
  const qc = useQueryClient();
  const { data } = useQuery(templatesOpts);
  const install = useServerFn(installWorkflowTemplate);
  const [busy, setBusy] = useState<string | null>(null);
  if (!data?.templates?.length) return null;

  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="mb-4 flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-primary" />
        <h2 className="font-medium">Templates library</h2>
        <span className="text-xs text-muted-foreground">One-click install</span>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {data.templates.map((t: any) => {
          const Icon = TEMPLATE_ICONS[t.icon] ?? Zap;
          return (
            <div key={t.slug} className="group flex flex-col rounded-lg border bg-background/50 p-4 transition hover:border-primary/40 hover:shadow-sm">
              <div className="mb-2 flex items-start justify-between gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <Icon className="h-4 w-4" />
                </div>
                <Badge variant="outline" className="text-[10px]">{CATEGORY_LABELS[t.category] ?? t.category}</Badge>
              </div>
              <h3 className="text-sm font-medium leading-tight">{t.name}</h3>
              <p className="mt-1 line-clamp-2 flex-1 text-xs text-muted-foreground">{t.description}</p>
              <div className="mt-3 flex items-center justify-between">
                <span className="text-[10px] text-muted-foreground">{t.actions.length} action{t.actions.length === 1 ? "" : "s"}</span>
                <Button
                  size="sm"
                  variant={t.installed ? "outline" : "default"}
                  disabled={t.installed || busy === t.slug}
                  onClick={async () => {
                    setBusy(t.slug);
                    try {
                      await install({ data: { slug: t.slug } });
                      toast.success(`Installed: ${t.name}`);
                      qc.invalidateQueries({ queryKey: ["workflows"] });
                      qc.invalidateQueries({ queryKey: ["workflow-templates"] });
                    } catch (e: any) {
                      toast.error(e?.message ?? "Install failed");
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  {t.installed ? <><Check className="h-3 w-3" /> Installed</> : busy === t.slug ? "Installing…" : <><Plus className="h-3 w-3" /> Install</>}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Seeded workflows whose steps run in the backend, so they have no editable actions.
const BUILT_IN = new Set([
  "New Lead Follow-up",
  "Proposal Accepted → Invoice",
  "Invoice Paid → Project Active",
  "Project Active → Welcome Sequence",
]);

export const Route = createFileRoute("/_authenticated/workflows")({
  head: () => ({ meta: [{ title: "Workflows — SML Solutions" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(opts),
  component: WorkflowsPage,
});

const TRIGGERS = [
  { value: "lead_created", label: "New lead created" },
  { value: "lead_score_threshold", label: "Lead score reaches threshold" },
  { value: "lead_qualification_changed", label: "Lead qualification changes" },
  { value: "lead_stage_changed", label: "Lead stage changes" },
  { value: "tag_added", label: "Tag added to lead" },
  { value: "no_reply_for_hours", label: "No reply for N hours" },
];

const ACTIONS = [
  { value: "assign_agent", label: "Assign agent" },
  { value: "add_tag", label: "Add tag" },
  { value: "set_stage", label: "Set lead stage" },
  { value: "send_email", label: "Send email" },
  { value: "create_reminder", label: "Create reminder" },
  { value: "webhook_out", label: "Send webhook" },
];

function WorkflowsPage() {
  const { data } = useSuspenseQuery(opts);
  const qc = useQueryClient();
  const toggleFn = useServerFn(toggleWorkflow);
  const deleteFn = useServerFn(deleteWorkflow);
  const [editing, setEditing] = useState<any | null>(null);
  const [open, setOpen] = useState(false);

  const actionsByWf = data.actions.reduce<Record<string, any[]>>((acc, a) => {
    (acc[a.workflow_id] ??= []).push(a); return acc;
  }, {});
  const runsByWf = data.runs.reduce<Record<string, { ok: number; fail: number }>>((acc, r) => {
    const k = acc[r.workflow_id] ??= { ok: 0, fail: 0 };
    if (r.status === "success") k.ok++; else k.fail++;
    return acc;
  }, {});

  return (
    <div className="h-full overflow-auto p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold">Workflows</h1>
            <p className="text-sm text-muted-foreground">Automate actions when leads change. No code required.</p>
          </div>
          <Button onClick={() => { setEditing(null); setOpen(true); }} className="gradient-brand border-0 text-white">
            <Plus className="h-4 w-4" /> New workflow
          </Button>
        </div>

        <TemplatesGallery />

        {data.workflows.length === 0 ? (
          <div className="rounded-xl border border-dashed bg-card p-10 text-center">
            <Zap className="mx-auto h-10 w-10 text-muted-foreground" />
            <h3 className="mt-3 font-medium">No workflows yet</h3>
            <p className="mt-1 text-sm text-muted-foreground">Create your first automation to assign agents, tag leads, or send emails automatically.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {data.workflows.map((wf: any) => {
              const acts = actionsByWf[wf.id] ?? [];
              const stats = runsByWf[wf.id] ?? { ok: 0, fail: 0 };
              return (
                <div key={wf.id} className="rounded-xl border bg-card p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate font-medium">{wf.name}</h3>
                        {!wf.is_active && <Badge variant="outline" className="text-xs">Paused</Badge>}
                      </div>
                      {wf.description && <p className="mt-1 text-xs text-muted-foreground">{wf.description}</p>}
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                        <Badge variant="secondary" className="gap-1"><Zap className="h-3 w-3" />{TRIGGERS.find(t => t.value === wf.trigger_type)?.label ?? wf.trigger_type}</Badge>
                        <ChevronRight className="h-3 w-3 text-muted-foreground" />
                        {acts.length === 0 ? <span className="text-muted-foreground">{BUILT_IN.has(wf.name) ? "Built-in steps" : "No actions yet"}</span> : acts.map((a, i) => (
                          <Badge key={i} variant="outline" className="text-xs">{ACTIONS.find(x => x.value === a.action_type)?.label ?? a.action_type}</Badge>
                        ))}
                      </div>
                      <div className="mt-2 flex items-center gap-3 text-[11px] text-muted-foreground">
                        <span className="flex items-center gap-1"><Activity className="h-3 w-3" />{stats.ok} success · {stats.fail} failed</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Switch checked={wf.is_active} onCheckedChange={async (v) => {
                        await toggleFn({ data: { id: wf.id, is_active: v } });
                        qc.invalidateQueries({ queryKey: ["workflows"] });
                      }} />
                      <Button variant="ghost" size="sm" onClick={() => { setEditing({ ...wf, actions: acts }); setOpen(true); }}>Edit</Button>
                      <Button variant="ghost" size="icon" onClick={async () => {
                        if (!confirm("Delete this workflow?")) return;
                        await deleteFn({ data: { id: wf.id } });
                        toast.success("Deleted"); qc.invalidateQueries({ queryKey: ["workflows"] });
                      }}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <WorkflowEditor open={open} onClose={() => setOpen(false)} workflow={editing} onSaved={() => qc.invalidateQueries({ queryKey: ["workflows"] })} />
      </div>
    </div>
  );
}

function WorkflowEditor({ open, onClose, workflow, onSaved }: { open: boolean; onClose: () => void; workflow: any | null; onSaved: () => void }) {
  const save = useServerFn(saveWorkflow);
  const [name, setName] = useState(workflow?.name ?? "");
  const [desc, setDesc] = useState(workflow?.description ?? "");
  const [trigger, setTrigger] = useState(workflow?.trigger_type ?? "lead_created");
  const [triggerCfg, setTriggerCfg] = useState<any>(workflow?.trigger_config ?? {});
  const [actions, setActions] = useState<any[]>(workflow?.actions ?? []);
  const [busy, setBusy] = useState(false);

  // reset on open
  useState(() => 0);
  if (open && workflow && name !== workflow.name && actions.length === 0 && (workflow.actions?.length ?? 0) > 0) {
    setName(workflow.name); setDesc(workflow.description ?? "");
    setTrigger(workflow.trigger_type); setTriggerCfg(workflow.trigger_config ?? {});
    setActions(workflow.actions ?? []);
  }

  const handleSave = async () => {
    if (!name.trim()) return toast.error("Name is required");
    setBusy(true);
    try {
      await save({ data: {
        id: workflow?.id, name, description: desc || null,
        trigger_type: trigger as any, trigger_config: triggerCfg, is_active: workflow?.is_active ?? true,
        actions: actions.map((a) => ({ action_type: a.action_type, action_config: a.action_config ?? {} })),
      }});
      toast.success("Saved"); onSaved(); onClose();
      setName(""); setDesc(""); setTrigger("lead_created"); setTriggerCfg({}); setActions([]);
    } catch (e: any) { toast.error(e?.message ?? "Failed to save"); }
    finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{workflow ? "Edit workflow" : "New workflow"}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div>
            <Label className="text-xs">Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Hot lead auto-assign" />
          </div>
          <div>
            <Label className="text-xs">Description (optional)</Label>
            <Textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={2} />
          </div>
          <div className="rounded-lg border bg-card p-3">
            <Label className="text-xs flex items-center gap-1"><Zap className="h-3 w-3" /> When</Label>
            <Select value={trigger} onValueChange={(v) => { setTrigger(v); setTriggerCfg({}); }}>
              <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
              <SelectContent>{TRIGGERS.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
            </Select>
            <TriggerConfig type={trigger} cfg={triggerCfg} setCfg={setTriggerCfg} />
          </div>

          <div className="rounded-lg border bg-card p-3">
            <div className="mb-2 flex items-center justify-between">
              <Label className="text-xs flex items-center gap-1"><Play className="h-3 w-3" /> Then do</Label>
              <Button size="sm" variant="outline" onClick={() => setActions([...actions, { action_type: "add_tag", action_config: {} }])}>
                <Plus className="h-3 w-3" /> Add action
              </Button>
            </div>
            <div className="space-y-2">
              {actions.length === 0 && <p className="text-xs text-muted-foreground">No actions yet</p>}
              {actions.map((a, i) => (
                <div key={i} className="rounded border bg-background p-2">
                  <div className="flex items-center gap-2">
                    <Select value={a.action_type} onValueChange={(v) => {
                      const next = [...actions]; next[i] = { action_type: v, action_config: {} }; setActions(next);
                    }}>
                      <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                      <SelectContent>{ACTIONS.map(x => <SelectItem key={x.value} value={x.value}>{x.label}</SelectItem>)}</SelectContent>
                    </Select>
                    <Button size="icon" variant="ghost" onClick={() => setActions(actions.filter((_, j) => j !== i))}>
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                  <ActionConfig type={a.action_type} cfg={a.action_config ?? {}} setCfg={(c) => {
                    const next = [...actions]; next[i] = { ...a, action_config: c }; setActions(next);
                  }} />
                </div>
              ))}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSave} disabled={busy} className="gradient-brand border-0 text-white">Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TriggerConfig({ type, cfg, setCfg }: { type: string; cfg: any; setCfg: (c: any) => void }) {
  if (type === "lead_score_threshold") return (
    <div className="mt-2"><Label className="text-xs">Minimum score</Label>
      <Input type="number" min={0} max={100} value={cfg.min_score ?? 80} onChange={(e) => setCfg({ ...cfg, min_score: Number(e.target.value) })} />
    </div>
  );
  if (type === "lead_qualification_changed") return (
    <div className="mt-2"><Label className="text-xs">Becomes</Label>
      <Select value={cfg.qualification ?? ""} onValueChange={(v) => setCfg({ ...cfg, qualification: v })}>
        <SelectTrigger><SelectValue placeholder="Any" /></SelectTrigger>
        <SelectContent>{["new", "qualified", "unqualified", "customer"].map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
  if (type === "lead_stage_changed") return (
    <div className="mt-2"><Label className="text-xs">Becomes</Label>
      <Select value={cfg.stage ?? ""} onValueChange={(v) => setCfg({ ...cfg, stage: v })}>
        <SelectTrigger><SelectValue placeholder="Any" /></SelectTrigger>
        <SelectContent>{["new", "contacted", "qualified", "follow_up", "booked", "closed", "lost"].map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
  if (type === "tag_added") return (
    <div className="mt-2"><Label className="text-xs">Tag</Label>
      <Input value={cfg.tag ?? ""} onChange={(e) => setCfg({ ...cfg, tag: e.target.value })} placeholder="e.g. vip" />
    </div>
  );
  if (type === "no_reply_for_hours") return (
    <div className="mt-2"><Label className="text-xs">Hours of silence</Label>
      <Input type="number" min={1} value={cfg.hours ?? 24} onChange={(e) => setCfg({ ...cfg, hours: Number(e.target.value) })} />
    </div>
  );
  return null;
}

function ActionConfig({ type, cfg, setCfg }: { type: string; cfg: any; setCfg: (c: any) => void }) {
  if (type === "assign_agent") return <div className="mt-2"><Label className="text-xs">Agent user ID</Label><Input value={cfg.agent_id ?? ""} onChange={(e) => setCfg({ ...cfg, agent_id: e.target.value })} placeholder="uuid from team" /></div>;
  if (type === "add_tag") return <div className="mt-2"><Label className="text-xs">Tag</Label><Input value={cfg.tag ?? ""} onChange={(e) => setCfg({ ...cfg, tag: e.target.value })} placeholder="e.g. urgent" /></div>;
  if (type === "set_stage") return (
    <div className="mt-2"><Label className="text-xs">Stage</Label>
      <Select value={cfg.stage ?? ""} onValueChange={(v) => setCfg({ ...cfg, stage: v })}>
        <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
        <SelectContent>{["new", "contacted", "qualified", "follow_up", "booked", "closed", "lost"].map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
  if (type === "send_email") return (
    <div className="mt-2 space-y-2">
      <div><Label className="text-xs">To (leave blank to use lead's email)</Label><Input value={cfg.to ?? ""} onChange={(e) => setCfg({ ...cfg, to: e.target.value })} /></div>
      <div><Label className="text-xs">Subject</Label><Input value={cfg.subject ?? ""} onChange={(e) => setCfg({ ...cfg, subject: e.target.value })} /></div>
      <div><Label className="text-xs">Body</Label><Textarea value={cfg.body ?? ""} onChange={(e) => setCfg({ ...cfg, body: e.target.value })} rows={3} /></div>
    </div>
  );
  if (type === "create_reminder") return (
    <div className="mt-2 grid grid-cols-2 gap-2">
      <div><Label className="text-xs">Title</Label><Input value={cfg.title ?? ""} onChange={(e) => setCfg({ ...cfg, title: e.target.value })} /></div>
      <div><Label className="text-xs">In hours</Label><Input type="number" min={1} value={cfg.in_hours ?? 24} onChange={(e) => setCfg({ ...cfg, in_hours: Number(e.target.value) })} /></div>
    </div>
  );
  if (type === "webhook_out") return (
    <div className="mt-2"><Label className="text-xs">Event name</Label>
      <Select value={cfg.event ?? "lead.created"} onValueChange={(v) => setCfg({ ...cfg, event: v })}>
        <SelectTrigger><SelectValue /></SelectTrigger>
        <SelectContent>{["lead.created", "lead.qualified", "lead.stage_changed", "appointment.booked", "message.received"].map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
  return null;
}
