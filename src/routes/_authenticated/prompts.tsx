import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { listPrompts, savePrompt, deletePrompt, createFromTemplate, testPrompt } from "@/lib/prompts.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Plus, Trash2, Sparkles, LayoutTemplate } from "lucide-react";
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
  const [showTemplates, setShowTemplates] = useState(false);
  const selected = data.prompts.find((p: any) => p.id === selectedId) ?? data.prompts[0];
  const qc = useQueryClient();
  const fromTpl = useServerFn(createFromTemplate);

  const catLabel = (c: string) => data.categories.find((k: any) => k.value === c)?.label ?? c;
  const catIcon = (c: string) => data.categories.find((k: any) => k.value === c)?.icon ?? "✨";

  return (
    <div className="grid h-full md:grid-cols-[300px_1fr]">
      <aside className="border-r border-border bg-card p-4 overflow-auto">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold uppercase text-muted-foreground">Prompts</h2>
          <div className="flex gap-1">
            <Button size="icon" variant="ghost" title="From template" onClick={() => setShowTemplates(true)}><LayoutTemplate className="h-4 w-4" /></Button>
            <Button size="icon" variant="ghost" title="New blank" onClick={() => { setSelectedId("__new__"); setShowTemplates(false); }}><Plus className="h-4 w-4" /></Button>
          </div>
        </div>
        <div className="space-y-1">
          {data.prompts.map((p: any) => (
            <button key={p.id} onClick={() => { setSelectedId(p.id); setShowTemplates(false); }}
              className={`block w-full rounded-md px-3 py-2 text-left text-sm ${selectedId === p.id && !showTemplates ? "bg-accent" : "hover:bg-accent/50"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate">{catIcon(p.category)} {p.name}</span>
                {p.is_active && <Sparkles className="h-3 w-3 shrink-0 text-primary" />}
              </div>
              <div className="mt-0.5 flex items-center gap-1">
                <Badge variant="outline" className="text-[9px] px-1 py-0">{catLabel(p.category)}</Badge>
                <span className="truncate text-[10px] text-muted-foreground">{p.model}</span>
              </div>
            </button>
          ))}
        </div>
      </aside>
      <div className="overflow-auto p-6">
        {showTemplates ? (
          <div className="mx-auto max-w-3xl">
            <h1 className="font-display text-2xl font-semibold">Template library</h1>
            <p className="text-sm text-muted-foreground">One-click starters for common agent roles. Tweak after cloning.</p>
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {data.templates.map((t: any, i: number) => (
                <div key={i} className="rounded-xl border border-border bg-card p-5">
                  <div className="flex items-center justify-between">
                    <Badge variant="outline" className="text-xs">{catIcon(t.category)} {catLabel(t.category)}</Badge>
                  </div>
                  <h3 className="mt-2 font-display text-base font-semibold">{t.name}</h3>
                  <p className="mt-1 text-xs text-muted-foreground">{t.description}</p>
                  <Button size="sm" className="mt-4 w-full gradient-brand border-0 text-white" onClick={async () => {
                    try {
                      const res = await fromTpl({ data: { template_index: i } });
                      qc.invalidateQueries({ queryKey: ["prompts"] });
                      setSelectedId(res.id); setShowTemplates(false);
                      toast.success("Template cloned");
                    } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
                  }}>Use this template</Button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <PromptEditor key={selectedId ?? "new"} prompt={selectedId === "__new__" ? null : selected}
            models={data.models} categories={data.categories} onSaved={(id) => setSelectedId(id)} />
        )}
      </div>
    </div>
  );
}

function PromptEditor({ prompt, models, categories, onSaved }: { prompt: any; models: readonly string[]; categories: readonly any[]; onSaved: (id: string) => void }) {
  const [name, setName] = useState(prompt?.name ?? "New prompt");
  const [systemPrompt, setSp] = useState(prompt?.system_prompt ?? "");
  const [model, setModel] = useState(prompt?.model ?? models[0]);
  const [isActive, setActive] = useState(prompt?.is_active ?? false);
  const [category, setCategory] = useState(prompt?.category ?? "general");
  const [keywords, setKeywords] = useState((prompt?.intent_keywords ?? []).join(", "));
  const [description, setDescription] = useState(prompt?.description ?? "");
  const [abVariant, setAbVariant] = useState(prompt?.ab_variant ?? "");
  const [testInput, setTestInput] = useState("Hi, can you tell me your pricing?");
  const [testOutput, setTestOutput] = useState<{ reply?: string; error?: string; latency_ms?: number } | null>(null);
  const [testing, setTesting] = useState(false);
  const save = useServerFn(savePrompt);
  const del = useServerFn(deletePrompt);
  const runTest = useServerFn(testPrompt);
  const qc = useQueryClient();
  const [isActive, setActive] = useState(prompt?.is_active ?? false);
  const [category, setCategory] = useState(prompt?.category ?? "general");
  const [keywords, setKeywords] = useState((prompt?.intent_keywords ?? []).join(", "));
  const [description, setDescription] = useState(prompt?.description ?? "");
  const save = useServerFn(savePrompt);
  const del = useServerFn(deletePrompt);
  const qc = useQueryClient();

  const onSave = async () => {
    try {
      const kw = keywords.split(",").map((s: string) => s.trim()).filter(Boolean);
      const res = await save({
        data: {
          id: prompt?.id, name, system_prompt: systemPrompt, model,
          is_active: isActive, category,
          intent_keywords: kw,
          description: description || null,
        },
      });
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
        <div><Label>Category</Label>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{categories.map((c) => <SelectItem key={c.value} value={c.value}>{c.icon} {c.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label>Model</Label>
          <Select value={model} onValueChange={setModel}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{models.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label>Description (optional)</Label><Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="One-line description" /></div>
      </div>
      <div>
        <Label>Intent keywords (comma-separated)</Label>
        <Input value={keywords} onChange={(e) => setKeywords(e.target.value)}
          placeholder="e.g. price, demo, quote, pricing" />
        <p className="mt-1 text-xs text-muted-foreground">When an inbound message contains any of these keywords, this prompt is auto-selected.</p>
      </div>
      <div>
        <Label>System prompt</Label>
        <Textarea value={systemPrompt} onChange={(e) => setSp(e.target.value)} rows={18} className="font-mono text-xs" />
      </div>
      <div className="flex items-center justify-between rounded-lg border border-border bg-card p-4">
        <div>
          <div className="text-sm font-medium">Active in this category</div>
          <div className="text-xs text-muted-foreground">Fallback when no keyword matches</div>
        </div>
        <Switch checked={isActive} onCheckedChange={setActive} />
      </div>
      <Button onClick={onSave} className="gradient-brand border-0 text-white">Save prompt</Button>
    </div>
  );
}
