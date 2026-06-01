import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  listSequences, upsertSequence, deleteSequence, DEFAULT_SEQUENCE_STEPS,
  type FollowupStep,
} from "@/lib/followup-sequences.functions";

export const Route = createFileRoute("/_authenticated/sequences")({
  component: SequencesPage,
});

type Draft = {
  id?: string;
  name: string;
  trigger_stage: "new" | "contacted" | "qualified" | "proposal";
  steps: FollowupStep[];
  is_active: boolean;
};

const blank: Draft = {
  name: "New sequence",
  trigger_stage: "new",
  steps: DEFAULT_SEQUENCE_STEPS,
  is_active: true,
};

function SequencesPage() {
  const qc = useQueryClient();
  const fetchList = useServerFn(listSequences);
  const saveFn = useServerFn(upsertSequence);
  const delFn = useServerFn(deleteSequence);
  const q = useQuery({ queryKey: ["sequences"], queryFn: () => fetchList() });
  const [draft, setDraft] = useState<Draft | null>(null);

  const save = useMutation({
    mutationFn: (d: Draft) => saveFn({ data: d }),
    onSuccess: () => { toast.success("Saved"); qc.invalidateQueries({ queryKey: ["sequences"] }); setDraft(null); },
    onError: (e: any) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => delFn({ data: { id } }),
    onSuccess: () => { toast.success("Deleted"); qc.invalidateQueries({ queryKey: ["sequences"] }); },
  });

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-2xl font-semibold">Follow-up Sequences</h1>
            <p className="text-sm text-muted-foreground">Configure 24h / 72h / 7d nurture cadences for new leads.</p>
          </div>
          <Button onClick={() => setDraft({ ...blank })}><Plus className="mr-2 h-4 w-4" />New sequence</Button>
        </div>

        {draft && <Editor draft={draft} onChange={setDraft} onSave={() => save.mutate(draft)} onCancel={() => setDraft(null)} saving={save.isPending} />}

        <div className="grid gap-3">
          {q.data?.sequences.map((s: any) => (
            <Card key={s.id}>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                <div>
                  <CardTitle className="text-base">{s.name}</CardTitle>
                  <p className="text-xs text-muted-foreground">Trigger: stage = {s.trigger_stage} · {s.steps?.length ?? 0} steps · {s.is_active ? "active" : "paused"}</p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setDraft({
                    id: s.id, name: s.name, trigger_stage: s.trigger_stage,
                    steps: s.steps as FollowupStep[], is_active: s.is_active,
                  })}>Edit</Button>
                  <Button size="sm" variant="ghost" onClick={() => remove.mutate(s.id)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </CardHeader>
            </Card>
          ))}
          {!q.data?.sequences.length && !draft && (
            <p className="text-sm text-muted-foreground">No sequences yet. Create one to start nurturing leads automatically.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function Editor({ draft, onChange, onSave, onCancel, saving }: {
  draft: Draft; onChange: (d: Draft) => void; onSave: () => void; onCancel: () => void; saving: boolean;
}) {
  const setStep = (i: number, patch: Partial<FollowupStep>) => {
    const steps = draft.steps.map((s, idx) => idx === i ? { ...s, ...patch } : s);
    onChange({ ...draft, steps });
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{draft.id ? "Edit" : "New"} sequence</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="text-xs font-medium text-muted-foreground">Name</label>
            <Input value={draft.name} onChange={(e) => onChange({ ...draft, name: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">Trigger stage</label>
            <Select value={draft.trigger_stage} onValueChange={(v: any) => onChange({ ...draft, trigger_stage: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="new">new</SelectItem>
                <SelectItem value="contacted">contacted</SelectItem>
                <SelectItem value="qualified">qualified</SelectItem>
                <SelectItem value="proposal">proposal</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-3">
          {draft.steps.map((s, i) => (
            <div key={i} className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-[100px_140px_1fr_auto]">
              <div>
                <label className="text-xs text-muted-foreground">Hours</label>
                <Input type="number" min={1} value={s.delay_hours} onChange={(e) => setStep(i, { delay_hours: Number(e.target.value) })} />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Channel</label>
                <Select value={s.channel} onValueChange={(v: any) => setStep(i, { channel: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="whatsapp">whatsapp</SelectItem>
                    <SelectItem value="email">email</SelectItem>
                    <SelectItem value="sms">sms</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Message (supports {"{{name}}"})</label>
                <Textarea rows={2} value={s.message} onChange={(e) => setStep(i, { message: e.target.value })} />
              </div>
              <div className="flex items-end">
                <Button size="icon" variant="ghost" onClick={() => onChange({ ...draft, steps: draft.steps.filter((_, idx) => idx !== i) })}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={() => onChange({ ...draft, steps: [...draft.steps, { delay_hours: 24, channel: "whatsapp", message: "" }] })}>
            <Plus className="mr-2 h-4 w-4" />Add step
          </Button>
        </div>

        <div className="flex items-center justify-between border-t border-border pt-3">
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={draft.is_active} onCheckedChange={(v) => onChange({ ...draft, is_active: v })} />
            Active
          </label>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onCancel}>Cancel</Button>
            <Button onClick={onSave} disabled={saving}><Save className="mr-2 h-4 w-4" />Save</Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
