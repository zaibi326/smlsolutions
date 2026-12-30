import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { listInvoices, createInvoice, updateInvoiceStatus, deleteInvoice } from "@/lib/invoices.functions";
import { listContacts } from "@/lib/contacts.functions";
import { getBusinessProfile } from "@/lib/business.functions";
import { invoiceTotals } from "@/lib/client-details";
import { selectClass } from "@/components/client-details-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/invoices")({
  head: () => ({ meta: [{ title: "Invoices — SML Solutions" }] }),
  component: InvoicesPage,
});

const money = (cents: number, currency: string) =>
  `${currency} ${(cents / 100).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const STATUS_COLORS: Record<string, string> = {
  paid: "bg-emerald-500/15 text-emerald-600",
  sent: "bg-blue-500/15 text-blue-600",
};

function InvoicesPage() {
  const qc = useQueryClient();
  const listFn = useServerFn(listInvoices);
  const updateFn = useServerFn(updateInvoiceStatus);
  const deleteFn = useServerFn(deleteInvoice);
  const profileFn = useServerFn(getBusinessProfile);
  const { data, isLoading, error } = useQuery({ queryKey: ["invoices"], queryFn: () => listFn() });
  const profile = useQuery({ queryKey: ["business-profile"], queryFn: () => profileFn() });
  const [open, setOpen] = useState(false);

  const refresh = () => qc.invalidateQueries({ queryKey: ["invoices"] });
  const onError = (e: Error) => toast.error(e.message);
  const setStatus = useMutation({ mutationFn: (v: { id: string; status: "sent" | "paid" }) => updateFn({ data: v }), onSuccess: refresh, onError });
  const remove = useMutation({ mutationFn: (id: string) => deleteFn({ data: { id } }), onSuccess: refresh, onError });
  const invoices = data?.invoices ?? [];

  return (
    <div className="h-full overflow-auto p-4 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">Invoices</h1>
          <p className="text-sm text-muted-foreground">Create invoices with VAT, print them, and pass them to your accounting software.</p>
        </div>
        <Button className="shrink-0" disabled={profile.isLoading} onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" />New invoice</Button>
      </div>
      {open && (
        <NewInvoice
          currency={profile.data?.profile?.default_currency || "USD"}
          taxRate={Number(profile.data?.profile?.default_tax_rate ?? 0)}
          onClose={() => setOpen(false)}
          onCreated={() => { setOpen(false); refresh(); }}
        />
      )}

      <div className="mt-6 overflow-x-auto rounded-xl border border-border bg-card">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-muted-foreground">Loading…</div>
        ) : error ? (
          <div className="p-8 text-center text-sm text-destructive">{error.message}</div>
        ) : invoices.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">No invoices yet.</div>
        ) : (
          <table className="w-full min-w-[620px] text-sm">
            <thead className="border-b border-border text-left text-xs text-muted-foreground">
              <tr><th className="p-3">Number</th><th className="p-3">Client</th><th className="p-3">Total</th><th className="p-3">Status</th><th className="p-3 text-right">Actions</th></tr>
            </thead>
            <tbody>
              {invoices.map((inv) => (
                <tr key={inv.id} className="border-b border-border last:border-0">
                  <td className="p-3"><Link to="/invoice/$id" params={{ id: inv.id }} className="font-mono text-xs text-primary hover:underline">{inv.number || inv.id.slice(0, 8)}</Link></td>
                  <td className="p-3">{inv.contacts?.company_name || inv.contacts?.name || inv.contacts?.email || "—"}</td>
                  <td className="p-3 tabular-nums">{money(inv.amount_cents, inv.currency)}</td>
                  <td className="p-3"><span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_COLORS[inv.status] ?? "bg-muted text-muted-foreground"}`}>{inv.status}</span></td>
                  <td className="whitespace-nowrap p-3 text-right">
                    {inv.status === "draft" && <Button size="sm" variant="ghost" disabled={setStatus.isPending} onClick={() => setStatus.mutate({ id: inv.id, status: "sent" })}>Mark sent</Button>}
                    {inv.status === "sent" && <Button size="sm" variant="ghost" disabled={setStatus.isPending} onClick={() => setStatus.mutate({ id: inv.id, status: "paid" })}>Mark paid</Button>}
                    {inv.status === "draft" && (
                      <Button size="icon" variant="ghost" aria-label="Delete draft" onClick={() => { if (confirm("Delete this draft invoice?")) remove.mutate(inv.id); }}><Trash2 className="h-4 w-4" /></Button>
                    )}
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

type Line = { description: string; qty: string; price: string; tax: string };
const toLine = (l: Line) => ({
  description: l.description.trim(),
  qty: Number(l.qty) || 0,
  unit_price_cents: Math.round((Number(l.price) || 0) * 100),
  tax_rate: Number(l.tax) || 0,
});

function NewInvoice({ currency: startCurrency, taxRate, onClose, onCreated }: { currency: string; taxRate: number; onClose: () => void; onCreated: () => void }) {
  const createFn = useServerFn(createInvoice);
  const contactsFn = useServerFn(listContacts);
  const { data: contactsData } = useQuery({ queryKey: ["contacts-min"], queryFn: () => contactsFn() });
  const blank: Line = { description: "", qty: "1", price: "", tax: String(taxRate) };
  const [contactId, setContactId] = useState("");
  const [currency, setCurrency] = useState(startCurrency);
  const [due, setDue] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>([blank]);
  const items = lines.map(toLine);
  const totals = invoiceTotals(items);
  const ready = currency.length === 3 && items.length > 0 && items.every((l) => l.description && l.qty > 0);
  const setLine = (i: number, patch: Partial<Line>) => setLines(lines.map((l, n) => (n === i ? { ...l, ...patch } : l)));

  const create = useMutation({
    mutationFn: () => createFn({ data: { contact_id: contactId || undefined, currency, due_at: due || undefined, notes, line_items: items } }),
    onSuccess: () => { toast.success("Invoice created"); onCreated(); },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>New invoice</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="inv-client" className="text-xs">Client</Label>
              <select id="inv-client" className={selectClass} value={contactId} onChange={(e) => setContactId(e.target.value)}>
                <option value="">No client</option>
                {(contactsData?.contacts ?? []).map((c) => <option key={c.id} value={c.id}>{c.company_name || c.name || c.email || c.phone}</option>)}
              </select>
            </div>
            <div className="space-y-1.5"><Label htmlFor="inv-currency" className="text-xs">Currency</Label><Input id="inv-currency" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} /></div>
            <div className="space-y-1.5"><Label htmlFor="inv-due" className="text-xs">Due date</Label><Input id="inv-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></div>
          </div>
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2 sm:grid-cols-[3fr_1fr_1.4fr_1fr_auto]">
              <div className="col-span-4 space-y-1 sm:col-span-1"><Label htmlFor={`d${i}`} className="text-xs">Item</Label><Input id={`d${i}`} maxLength={500} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} /></div>
              <div className="space-y-1"><Label htmlFor={`q${i}`} className="text-xs">Qty</Label><Input id={`q${i}`} type="number" min={0} step="any" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></div>
              <div className="space-y-1"><Label htmlFor={`p${i}`} className="text-xs">Unit price</Label><Input id={`p${i}`} type="number" min={0} step="0.01" value={l.price} onChange={(e) => setLine(i, { price: e.target.value })} /></div>
              <div className="space-y-1"><Label htmlFor={`t${i}`} className="text-xs">VAT %</Label><Input id={`t${i}`} type="number" min={0} max={100} step="0.1" value={l.tax} onChange={(e) => setLine(i, { tax: e.target.value })} /></div>
              <Button variant="ghost" size="icon" aria-label="Remove item" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, n) => n !== i))}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          <Button variant="outline" size="sm" disabled={lines.length >= 50} onClick={() => setLines([...lines, blank])}><Plus className="mr-1 h-3.5 w-3.5" />Add item</Button>
          <Textarea aria-label="Notes" placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div className="space-y-1 text-right text-sm tabular-nums">
            <div className="text-muted-foreground">Net {money(totals.net_cents, currency)}</div>
            <div className="text-muted-foreground">VAT {money(totals.tax_cents, currency)}</div>
            <div className="font-semibold">Total {money(totals.total_cents, currency)}</div>
          </div>
        </div>
        <DialogFooter><Button onClick={() => create.mutate()} disabled={create.isPending || !ready}>{create.isPending ? "Creating…" : "Create invoice"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
