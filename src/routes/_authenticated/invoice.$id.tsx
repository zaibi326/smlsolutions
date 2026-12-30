import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Printer } from "lucide-react";
import { getInvoice } from "@/lib/invoices.functions";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/invoice/$id")({
  head: () => ({ meta: [{ title: "Invoice — SML Solutions" }] }),
  component: InvoicePage,
});

const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");

function Party({ title, p }: { title: string; p: Record<string, string> }) {
  const rows = [
    [p.address, p.city, p.country].filter(Boolean).join(", "),
    p.trn && `TRN ${p.trn}`,
    p.trade_licence && `Trade licence ${p.trade_licence}`,
    p.peppol_id && `Peppol ID ${p.peppol_id}`,
    p.email,
    p.phone,
  ].filter(Boolean);
  return (
    <div className="min-w-0">
      <div className="text-xs text-neutral-500">{title}</div>
      <div className="mt-1 break-words font-semibold">{p.legal_name || "Not set"}</div>
      {rows.map((r) => <div key={r} className="break-words text-sm text-neutral-600">{r}</div>)}
    </div>
  );
}

function InvoicePage() {
  const { id } = Route.useParams();
  const fetchInvoice = useServerFn(getInvoice);
  const { data: inv, isLoading, error } = useQuery({ queryKey: ["invoice", id], queryFn: () => fetchInvoice({ data: { id } }) });
  if (isLoading) return <div className="p-8 text-center text-sm text-muted-foreground">Loading…</div>;
  if (error || !inv) return <div className="p-8 text-center text-sm text-destructive">{error?.message ?? "Invoice not found"}</div>;

  const num = (cents: number) => (cents / 100).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const missing = [...inv.missing.seller.map((m) => `Your ${m}`), ...inv.missing.buyer.map((m) => `Client ${m}`)];

  return (
    <div className="h-full overflow-auto p-4 print:h-auto print:overflow-visible print:p-0 sm:p-6">
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex items-center justify-between print:hidden">
          <Button asChild variant="ghost" size="sm"><Link to="/invoices"><ArrowLeft className="mr-1 h-4 w-4" />Invoices</Link></Button>
          <Button size="sm" onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" />Print or save PDF</Button>
        </div>

        {inv.currency === "AED" && (
          <div className="rounded-lg border border-border bg-card p-4 text-sm print:hidden">
            <div className="font-medium">{missing.length ? "Details still missing for a UAE e-invoice" : "Main details for a UAE e-invoice are filled in"}</div>
            {missing.length > 0 && (
              <p className="mt-1 text-muted-foreground">
                {missing.join(", ")}. Add yours in <Link to="/business" className="text-primary underline">Business</Link>
                {inv.contact_id && <> and the client's in <Link to="/leads/$id" params={{ id: inv.contact_id }} className="text-primary underline">the lead</Link></>}.
              </p>
            )}
            <p className="mt-1 text-muted-foreground">This page is not an e-invoice. Your accounting software issues that through an accredited provider.</p>
          </div>
        )}

        <article className="rounded-lg border border-border bg-white p-5 text-neutral-900 print:border-0 print:p-0 sm:p-8">
          <header className="flex flex-wrap items-start justify-between gap-4">
            <h1 className="font-display text-2xl font-semibold">Invoice</h1>
            <dl className="grid grid-cols-[auto_auto] gap-x-4 text-sm">
              <dt className="text-neutral-500">Number</dt><dd className="text-right">{inv.external_number || inv.number || inv.id.slice(0, 8)}</dd>
              {inv.external_number && <><dt className="text-neutral-500">CRM number</dt><dd className="text-right">{inv.number}</dd></>}
              <dt className="text-neutral-500">Date</dt><dd className="text-right">{day(inv.issued_at)}</dd>
              <dt className="text-neutral-500">Due</dt><dd className="text-right">{day(inv.due_at)}</dd>
              <dt className="text-neutral-500">Status</dt><dd className="text-right capitalize">{inv.status}</dd>
            </dl>
          </header>
          <div className="mt-6 grid gap-6 sm:grid-cols-2 print:grid-cols-2">
            <Party title="From" p={inv.seller} />
            <Party title="To" p={inv.buyer} />
          </div>
          <div className="mt-8 overflow-x-auto">
            <table className="w-full min-w-[460px] text-sm tabular-nums">
              <thead><tr className="border-b border-neutral-300 text-left text-xs text-neutral-500">
                <th className="py-2 pr-2">Item</th><th className="p-2 text-right">Qty</th><th className="p-2 text-right">Price</th><th className="p-2 text-right">VAT</th><th className="py-2 pl-2 text-right">Net</th>
              </tr></thead>
              <tbody>{inv.lines.map((l, i) => (
                <tr key={i} className="border-b border-neutral-200">
                  <td className="py-2 pr-2">{l.description}</td><td className="p-2 text-right">{l.qty}</td><td className="p-2 text-right">{num(l.unit_price_cents)}</td>
                  <td className="p-2 text-right">{l.tax_rate}%</td><td className="py-2 pl-2 text-right">{num(Math.round(l.qty * l.unit_price_cents))}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <dl className="ml-auto mt-4 grid w-fit grid-cols-[auto_auto] gap-x-8 gap-y-1 text-right text-sm tabular-nums">
            <dt className="text-neutral-500">Net</dt><dd>{num(inv.totals.net_cents)}</dd>
            <dt className="text-neutral-500">VAT</dt><dd>{num(inv.totals.tax_cents)}</dd>
            <dt className="font-semibold">Total {inv.currency}</dt><dd className="font-semibold">{num(inv.totals.total_cents)}</dd>
          </dl>
          {inv.notes && <p className="mt-6 whitespace-pre-wrap text-sm text-neutral-600">{inv.notes}</p>}
        </article>

        {inv.accounting.length > 0 && (
          <section className="rounded-lg border border-border bg-card p-4 text-sm print:hidden">
            <h2 className="font-medium">From accounting software</h2>
            <ul className="mt-2 space-y-1 text-muted-foreground">
              {inv.accounting.map((e, i) => <li key={i}>{day(e.at)}: {e.status}{e.external_number && `, number ${e.external_number}`}{e.message && `. ${e.message}`}</li>)}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
