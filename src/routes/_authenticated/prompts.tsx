import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { listPrompts, savePrompt, deletePrompt } from "@/lib/prompts.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2, Sparkles } from "lucide-react";
import { toast } from "sonner";

const opts = queryOptions({ queryKey: ["prompts"], queryFn: () => listPrompts() });

export const Route = createFileRoute("/_authenticated/prompts")({
  head: () => ({ meta: [{ title: "Agent Prompts — Inboxly" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(opts),
  component: PromptsPage,
});

function PromptsPage() {
  const { data } = useSuspenseQuery(opts);
  const [selectedId, setSelectedId] = useState<string | null>(data.prompts[0]?.id ?? null);
  const selected = data.prompts.find((p: any) => p.id === selectedId) ?? data.prompts[0];

  return (
    <div className="grid h-full md:grid-cols-[280px_1fr]">
      <aside className="border-r border-border bg-card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold uppercase text-muted-foreground">Prompts</h2>
          <Button size="icon" variant="ghost" onClick={() => setSelectedId("__new__")}><Plus className="h-4 w-4" /></Button>
        </div>
        <div className="space-y-1">
          {data.prompts.map((p: any) => (
            <button key={p.id} onClick={() => setSelectedId(p.id)}
              className={`block w-full rounded-md px-3 py-2 text-left text-sm ${selectedId === p.id ? "bg-accent" : "hover:bg-accent/50"}`}>
              <div className="flex items-center justify-between">
                <span className="truncate">{p.name}</span>
                {p.is_active && <span className="text-[10px] text-primary"><Sparkles className="inline h-3 w-3" /></span>}
              </div>
              <div className="truncate text-[10px] text-muted-foreground">{p.model}</div>
            </button>
          ))}
        </div>
      </aside>
      <div className="overflow-auto p-6">
        <PromptEditor key={selectedId ?? "new"} prompt={selectedId === "__new__" ? null : selected} models={data.models} onSaved={(id) => setSelectedId(id)} />
      </div>
    </div>
  );
}

function PromptEditor({ prompt, models, onSaved }: { prompt: any; models: readonly string[]; onSaved: (id: string) => void }) {
  const [name, setName] = useState(prompt?.name ?? "New prompt");
  const [systemPrompt, setSp] = useState(prompt?.system_prompt ?? "");
  const [model, setModel] = useState(prompt?.model ?? models[0]);
  const [isActive, setActive] = useState(prompt?.is_active ?? false);
  const save = useServerFn(savePrompt);
  const del = useServerFn(deletePrompt);
  const qc = useQueryClient();

  const onSave = async () => {
    try {
      const res = await save({ data: { id: prompt?.id, name, system_prompt: systemPrompt, model, is_active: isActive } });
      qc.invalidateQueries({ queryKey: ["prompts"] });
      toast.success("Saved");
      onSaved(res.id);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Save failed"); }
  };

  const onDelete = async () => {
    if (!prompt?.id) return;
    if (!confirm("Delete this prompt?")) return;
    await del({ data: { id: prompt.id } });
    qc.invalidateQueries({ queryKey: ["prompts"] });
    toast.success("Deleted");
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-semibold">{prompt ? "Edit prompt" : "New prompt"}</h1>
        {prompt?.id && <Button variant="ghost" size="sm" onClick={onDelete}><Trash2 className="mr-2 h-4 w-4" />Delete</Button>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><Label>Model</Label>
          <Select value={model} onValueChange={setModel}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{models.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
      <div>
        <Label>System prompt</Label>
        <Textarea value={systemPrompt} onChange={(e) => setSp(e.target.value)} rows={18} className="font-mono text-xs" />
      </div>
      <div className="flex items-center justify-between rounded-lg border border-border bg-card p-4">
        <div>
          <div className="text-sm font-medium">Active prompt</div>
          <div className="text-xs text-muted-foreground">Use this prompt for all incoming WhatsApp conversations</div>
        </div>
        <Switch checked={isActive} onCheckedChange={setActive} />
      </div>
      <Button onClick={onSave} className="gradient-brand border-0 text-white">Save prompt</Button>
    </div>
  );
}
