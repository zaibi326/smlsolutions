import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { listInvoices, createInvoice, updateInvoiceStatus, deleteInvoice } from "@/lib/invoices.functions";
import { listContacts } from "@/lib/contacts.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Plus, Trash2, Send, ExternalLink, Copy } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/invoices")({
  head: () => ({ meta: [{ title: "Invoices — SML Solutions" }] }),
  component: InvoicesPage,
});

type LineItem = { description: string; qty: number; unit_price_cents: number };

function InvoicesPage() {
  const qc = useQueryClient();
  const listFn = useServerFn(listInvoices);
  const createFn = useServerFn(createInvoice);
  const updateFn = useServerFn(updateInvoiceStatus);
  const deleteFn = useServerFn(deleteInvoice);
  const contactsFn = useServerFn(listContacts);

  const { data, isLoading } = useQuery({ queryKey: ["invoices"], queryFn: () => listFn() });
  const { data: contactsData } = useQuery({ queryKey: ["contacts-min"], queryFn: () => contactsFn() });
  const contacts = (contactsData as { contacts?: Array<{ id: string; name?: string; email?: string }> })?.contacts ?? [];

  const [open, setOpen] = useState(false);
  const [contactId, setContactId] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<LineItem[]>([{ description: "", qty: 1, unit_price_cents: 0 }]);

  const create = useMutation({
    mutationFn: () =>
      createFn({ data: { contact_id: contactId || undefined, currency, notes, line_items: items } }),
    onSuccess: () => {
      toast.success("Invoice created");
      qc.invalidateQueries({ queryKey: ["invoices"] });
      setOpen(false);
      setItems([{ description: "", qty: 1, unit_price_cents: 0 }]);
      setNotes("");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const setStatus = useMutation({
    mutationFn: (v: { id: string; status: "sent" | "paid" | "void" }) =>
      updateFn({ data: v }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["invoices"] }),
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteFn({ data: { id } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["invoices"] }),
  });

  const total = items.reduce((s, i) => s + Math.round(i.qty * i.unit_price_cents), 0);
  const invoices = (data?.invoices ?? []) as Array<{
    id: string; number: string; amount_cents: number; currency: string; status: string;
    payment_url?: string | null; created_at: string;
    contacts?: { name?: string; email?: string } | null;
  }>;

  return (
    <div className="h-full overflow-auto p-6">
      <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3">
        <div className="flex items-center gap-2 text-sm">
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-amber-600">Coming soon</span>
          <span className="text-muted-foreground">Stripe checkout &amp; auto-paid receipts — abhi manually invoice track karein, Stripe activation next release mein.</span>
        </div>
      </div>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold">Invoices</h1>
          <p className="text-sm text-muted-foreground">Send and track payment requests.</p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button><Plus className="mr-2 h-4 w-4" />New invoice</Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl">
            <DialogHeader><DialogTitle>Create invoice</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <select className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm" value={contactId} onChange={(e) => setContactId(e.target.value)}>
                <option value="">— No contact —</option>
                {contacts.map((c) => <option key={c.id} value={c.id}>{c.name || c.email || c.id.slice(0, 8)}</option>)}
              </select>
              <div className="grid grid-cols-3 gap-2">
                <Input placeholder="Currency" value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
              </div>
              <div className="space-y-2">
                {items.map((it, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2">
                    <Input className="col-span-6" placeholder="Description" value={it.description}
                      onChange={(e) => setItems(items.map((x, i) => i === idx ? { ...x, description: e.target.value } : x))} />
                    <Input className="col-span-2" type="number" placeholder="Qty" value={it.qty}
                      onChange={(e) => setItems(items.map((x, i) => i === idx ? { ...x, qty: Number(e.target.value) } : x))} />
                    <Input className="col-span-3" type="number" placeholder="Unit (cents)" value={it.unit_price_cents}
                      onChange={(e) => setItems(items.map((x, i) => i === idx ? { ...x, unit_price_cents: Number(e.target.value) } : x))} />
                    <Button variant="ghost" size="icon" className="col-span-1" onClick={() => setItems(items.filter((_, i) => i !== idx))}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                ))}
                <Button variant="outline" size="sm" onClick={() => setItems([...items, { description: "", qty: 1, unit_price_cents: 0 }])}>
                  <Plus className="mr-2 h-3 w-3" />Add line
                </Button>
              </div>
              <Textarea placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
              <div className="text-right text-sm">Total: <span className="font-semibold">{currency} {(total / 100).toFixed(2)}</span></div>
            </div>
            <DialogFooter>
              <Button onClick={() => create.mutate()} disabled={create.isPending || items.length === 0}>Create</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="mt-6 rounded-xl border border-border bg-card">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-muted-foreground">Loading…</div>
        ) : invoices.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">No invoices yet.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="p-3">#</th><th className="p-3">Contact</th><th className="p-3">Amount</th>
                <th className="p-3">Status</th><th className="p-3">Payment link</th><th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => (
                <tr key={inv.id} className="border-b border-border last:border-0">
                  <td className="p-3 font-mono text-xs">{inv.number}</td>
                  <td className="p-3">{inv.contacts?.name || inv.contacts?.email || "—"}</td>
                  <td className="p-3 font-mono">{inv.currency} {(inv.amount_cents / 100).toFixed(2)}</td>
                  <td className="p-3"><span className={`rounded-full px-2 py-0.5 text-xs ${inv.status === "paid" ? "bg-emerald-500/15 text-emerald-600" : inv.status === "sent" ? "bg-blue-500/15 text-blue-600" : "bg-muted text-muted-foreground"}`}>{inv.status}</span></td>
                  <td className="p-3">
                    {inv.payment_url ? (
                      <div className="flex items-center gap-1">
                        <a href={inv.payment_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline"><ExternalLink className="h-3 w-3" />Open</a>
                        <Button size="icon" variant="ghost" onClick={() => { navigator.clipboard.writeText(inv.payment_url!); toast.success("Copied"); }}><Copy className="h-3 w-3" /></Button>
                      </div>
                    ) : <span className="text-xs text-muted-foreground">—</span>}
                  </td>
                  <td className="p-3 text-right">
                    {inv.status === "draft" && <Button size="sm" variant="ghost" onClick={() => setStatus.mutate({ id: inv.id, status: "sent" })}><Send className="mr-1 h-3 w-3" />Send</Button>}
                    {inv.status === "sent" && <Button size="sm" variant="ghost" onClick={() => setStatus.mutate({ id: inv.id, status: "paid" })}>Mark paid</Button>}
                    <Button size="icon" variant="ghost" onClick={() => remove.mutate(inv.id)}><Trash2 className="h-3 w-3" /></Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
