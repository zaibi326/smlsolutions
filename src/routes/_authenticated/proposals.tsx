import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { listProposals, createProposal, sendProposal, deleteProposal } from "@/lib/proposals.functions";
import { listContacts } from "@/lib/contacts.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { FileText, Plus, Send, Sparkles, Trash2, Copy, Eye } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/proposals")({
  head: () => ({ meta: [{ title: "Proposals — Inboxly" }] }),
  component: ProposalsPage,
});

function ProposalsPage() {
  const qc = useQueryClient();
  const listFn = useServerFn(listProposals);
  const createFn = useServerFn(createProposal);
  const sendFn = useServerFn(sendProposal);
  const delFn = useServerFn(deleteProposal);
  const contactsFn = useServerFn(listContacts);

  const { data, isLoading } = useQuery({ queryKey: ["proposals"], queryFn: () => listFn() });
  const { data: cd } = useQuery({ queryKey: ["contacts-min"], queryFn: () => contactsFn() });
  const contacts = (cd as { contacts?: Array<{ id: string; name?: string; email?: string }> })?.contacts ?? [];

  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [contactId, setContactId] = useState("");
  const [brief, setBrief] = useState("");
  const [useAi, setUseAi] = useState(true);
  const [contentMd, setContentMd] = useState("");

  const create = useMutation({
    mutationFn: () => createFn({ data: { title, contact_id: contactId || undefined, brief, use_ai: useAi, content_md: useAi ? undefined : contentMd } }),
    onSuccess: () => {
      toast.success("Proposal created");
      qc.invalidateQueries({ queryKey: ["proposals"] });
      setOpen(false); setTitle(""); setBrief(""); setContentMd("");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const send = useMutation({
    mutationFn: (id: string) => sendFn({ data: { id } }),
    onSuccess: () => { toast.success("Marked sent"); qc.invalidateQueries({ queryKey: ["proposals"] }); },
  });
  const remove = useMutation({
    mutationFn: (id: string) => delFn({ data: { id } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["proposals"] }),
  });

  const proposals = (data?.proposals ?? []) as Array<{
    id: string; title: string; status: string; public_token: string; created_at: string;
    viewed_at?: string | null; signed_at?: string | null;
    contacts?: { name?: string; email?: string } | null;
  }>;

  const linkOf = (token: string) => `${window.location.origin}/api/public/v1/proposals/${token}`;

  return (
    <div className="h-full overflow-auto p-6">
      <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm">
        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-amber-600">Coming soon</span>
        <span className="text-muted-foreground">Stripe-powered paid signatures — abhi click-to-sign use karein, payment-on-sign next release mein.</span>
      </div>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold">Proposals</h1>
          <p className="text-sm text-muted-foreground">AI-drafted client proposals with click-to-sign.</p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button><Plus className="mr-2 h-4 w-4" />New proposal</Button></DialogTrigger>
          <DialogContent className="max-w-2xl">
            <DialogHeader><DialogTitle>New proposal</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <Input placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
              <select className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm" value={contactId} onChange={(e) => setContactId(e.target.value)}>
                <option value="">— No contact —</option>
                {contacts.map((c) => <option key={c.id} value={c.id}>{c.name || c.email || c.id.slice(0, 8)}</option>)}
              </select>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} />
                <Sparkles className="h-3 w-3 text-primary" /> Generate with AI
              </label>
              {useAi ? (
                <Textarea rows={5} placeholder="Brief: scope, goals, budget hints…" value={brief} onChange={(e) => setBrief(e.target.value)} />
              ) : (
                <Textarea rows={10} placeholder="Markdown content…" value={contentMd} onChange={(e) => setContentMd(e.target.value)} />
              )}
            </div>
            <DialogFooter>
              <Button onClick={() => create.mutate()} disabled={create.isPending || !title}>Create</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="mt-6 grid gap-3">
        {isLoading ? (
          <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">Loading…</div>
        ) : proposals.length === 0 ? (
          <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">No proposals yet.</div>
        ) : proposals.map((p) => (
          <div key={p.id} className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-primary" />
                  <h3 className="truncate font-semibold">{p.title}</h3>
                  <span className={`rounded-full px-2 py-0.5 text-xs ${p.signed_at ? "bg-emerald-500/15 text-emerald-600" : p.status === "sent" ? "bg-blue-500/15 text-blue-600" : "bg-muted text-muted-foreground"}`}>
                    {p.signed_at ? "signed" : p.status}
                  </span>
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {p.contacts?.name || p.contacts?.email || "No contact"} • {new Date(p.created_at).toLocaleDateString()}
                  {p.viewed_at && <> • viewed</>}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <Button size="sm" variant="ghost" onClick={() => { navigator.clipboard.writeText(linkOf(p.public_token)); toast.success("Link copied"); }}><Copy className="mr-1 h-3 w-3" />Link</Button>
                <Button size="sm" variant="ghost" asChild><a href={linkOf(p.public_token)} target="_blank" rel="noreferrer"><Eye className="mr-1 h-3 w-3" />View</a></Button>
                {p.status === "draft" && <Button size="sm" variant="ghost" onClick={() => send.mutate(p.id)}><Send className="mr-1 h-3 w-3" />Send</Button>}
                <Button size="icon" variant="ghost" onClick={() => remove.mutate(p.id)}><Trash2 className="h-3 w-3" /></Button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
