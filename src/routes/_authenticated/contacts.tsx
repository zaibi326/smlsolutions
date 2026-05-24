import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { listContacts, updateContact } from "@/lib/contacts.functions";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { initials } from "@/lib/format";
import { toast } from "sonner";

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

function ContactsPage() {
  const { data } = useSuspenseQuery(opts);
  const [q, setQ] = useState("");
  const filtered = data.contacts.filter((c: any) =>
    [c.name, c.phone, c.email, ...(c.tags ?? [])].filter(Boolean).join(" ").toLowerCase().includes(q.toLowerCase())
  );

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between border-b border-border bg-card px-6 py-4">
        <div>
          <h1 className="font-display text-2xl font-semibold">Contacts</h1>
          <p className="text-sm text-muted-foreground">{data.contacts.length} leads in your CRM</p>
        </div>
        <Input placeholder="Search by name, phone, tag..." value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
      </header>
      <div className="scrollbar-thin flex-1 overflow-auto p-6">
        <div className="overflow-hidden rounded-lg border border-border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-secondary/60 text-left text-xs uppercase text-muted-foreground">
              <tr><th className="px-4 py-3">Contact</th><th className="px-4 py-3">Phone</th><th className="px-4 py-3">Qualification</th><th className="px-4 py-3">Score</th><th className="px-4 py-3">Tags</th><th className="px-4 py-3"></th></tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr><td colSpan={6} className="p-12 text-center text-muted-foreground">No contacts yet. They'll appear as WhatsApp messages come in.</td></tr>
              )}
              {filtered.map((c: any) => (
                <tr key={c.id} className="border-t border-border hover:bg-accent/30">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="grid h-9 w-9 place-items-center rounded-full bg-primary/10 text-xs font-semibold uppercase text-primary">{initials(c.name, c.phone)}</div>
                      <div><div className="font-medium">{c.name ?? "—"}</div><div className="text-xs text-muted-foreground">{c.email ?? ""}</div></div>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{c.phone}</td>
                  <td className="px-4 py-3"><Badge className={QUAL_COLORS[c.qualification ?? "new"]}>{c.qualification ?? "new"}</Badge></td>
                  <td className="px-4 py-3">{c.lead_score ?? 0}</td>
                  <td className="px-4 py-3"><div className="flex flex-wrap gap-1">{(c.tags ?? []).map((t: string) => <Badge key={t} variant="secondary" className="text-[10px]">{t}</Badge>)}</div></td>
                  <td className="px-4 py-3 text-right"><EditContact contact={c} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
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
                <SelectContent>{["new", "qualified", "unqualified", "customer"].map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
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
