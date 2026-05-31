import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { listContacts, updateContact } from "@/lib/contacts.functions";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { initials } from "@/lib/format";
import { toast } from "sonner";
import { Filter, X } from "lucide-react";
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
type ScoreBucket = "all" | "hot" | "warm" | "cold";

function ContactsPage() {
  const { data } = useSuspenseQuery(opts);
  const [q, setQ] = useState("");
  const [qualFilter, setQualFilter] = useState<string[]>([]);
  const [stageFilter, setStageFilter] = useState<string[]>([]);
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [scoreBucket, setScoreBucket] = useState<ScoreBucket>("all");
  const [sourceFilter, setSourceFilter] = useState<string>("all");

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
    const text = [c.name, c.phone, c.email, ...(c.tags ?? [])].filter(Boolean).join(" ").toLowerCase();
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
          <Input placeholder="Search name, phone, tag..." value={q} onChange={(e) => setQ(e.target.value)} className="w-64" />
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
              <tr><th className="px-4 py-3">Contact</th><th className="px-4 py-3">Phone</th><th className="px-4 py-3">Stage</th><th className="px-4 py-3">Qualification</th><th className="px-4 py-3">Score</th><th className="px-4 py-3">Tags</th><th className="px-4 py-3"></th></tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr><td colSpan={7} className="p-12 text-center text-muted-foreground">No contacts match these filters.</td></tr>
              )}
              {filtered.map((c: any) => {
                const score = c.lead_score ?? 0;
                const scoreColor = score >= 70 ? "text-destructive font-semibold" : score >= 40 ? "text-amber-600" : "text-muted-foreground";
                return (
                  <tr key={c.id} className="border-t border-border hover:bg-accent/30">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="grid h-9 w-9 place-items-center rounded-full bg-primary/10 text-xs font-semibold uppercase text-primary">{initials(c.name, c.phone)}</div>
                        <div><div className="font-medium">{c.name ?? "—"}</div><div className="text-xs text-muted-foreground">{c.email ?? ""}</div></div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{c.phone}</td>
                    <td className="px-4 py-3"><Badge variant="outline" className="text-[10px]">{c.lead_stage ?? "new"}</Badge></td>
                    <td className="px-4 py-3"><Badge className={QUAL_COLORS[c.qualification ?? "new"]}>{c.qualification ?? "new"}</Badge></td>
                    <td className={cn("px-4 py-3", scoreColor)}>{score}</td>
                    <td className="px-4 py-3"><div className="flex flex-wrap gap-1">{(c.tags ?? []).map((t: string) => <Badge key={t} variant="secondary" className="text-[10px]">{t}</Badge>)}</div></td>
                    <td className="px-4 py-3 text-right"><EditContact contact={c} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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

function EditContact({ contact }: { contact: any }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(contact.name ?? "");
  const [email, setEmail] = useState(contact.email ?? "");
  const [qualification, setQ] = useState(contact.qualification ?? "new");
  const [score, setScore] = useState(contact.lead_score ?? 0);
  const [notes, setNotes] = useState(contact.notes ?? "");
  const [tags, setTags] = useState((contact.tags ?? []).join(", "));
  const fn = useServerFn(updateContact);
  const qc = useQueryClient();

  const save = async () => {
    try {
      await fn({ data: {
        id: contact.id, name: name || null, email: email || null, qualification: qualification as any,
        lead_score: Number(score), notes: notes || null,
        tags: tags.split(",").map((t: string) => t.trim()).filter(Boolean),
      }});
      qc.invalidateQueries({ queryKey: ["contacts"] });
      setOpen(false);
      toast.success("Contact updated");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Save failed"); }
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild><Button size="sm" variant="ghost">Edit</Button></SheetTrigger>
      <SheetContent className="w-full sm:max-w-md">
        <SheetHeader><SheetTitle>{contact.name || contact.phone}</SheetTitle></SheetHeader>
        <div className="mt-6 space-y-3">
          <div><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div><Label>Email</Label><Input value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Qualification</Label>
              <Select value={qualification} onValueChange={setQ}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{QUALS.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label>Lead score (0–100)</Label><Input type="number" value={score} onChange={(e) => setScore(Number(e.target.value))} /></div>
          </div>
          <div><Label>Tags (comma separated)</Label><Input value={tags} onChange={(e) => setTags(e.target.value)} /></div>
          <div><Label>Notes</Label><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={5} /></div>
          <Button onClick={save} className="w-full gradient-brand border-0 text-white">Save</Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
