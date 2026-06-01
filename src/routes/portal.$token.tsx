import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

export const Route = createFileRoute("/portal/$token")({
  head: () => ({ meta: [{ title: "Client Portal" }] }),
  component: PortalPage,
});

type Summary = {
  contact?: { name?: string; email?: string; phone?: string; lead_stage?: string; company?: string } | null;
  nextAppointment?: { title?: string; start_at?: string; status?: string } | null;
  openInvoices?: number;
};
type Conv = { id: string; last_message?: string; last_message_at?: string; channel?: string };
type Inv = { id: string; number?: string; amount_cents: number; currency: string; status: string; payment_url?: string | null; due_at?: string | null };

function PortalPage() {
  const { token } = Route.useParams();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [conversations, setConversations] = useState<Conv[]>([]);
  const [invoices, setInvoices] = useState<Inv[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const base = `/api/public/portal/${token}`;
    Promise.all([
      fetch(`${base}/summary`).then((r) => r.json()),
      fetch(`${base}/messages`).then((r) => r.json()),
      fetch(`${base}/invoices`).then((r) => r.json()),
    ]).then(([s, m, i]) => {
      if (s?.error) { setError(s.error); return; }
      setSummary(s);
      setConversations(m?.conversations ?? []);
      setInvoices(i?.invoices ?? []);
    }).catch(() => setError("Failed to load portal"));
  }, [token]);

  if (error) {
    return <div className="grid min-h-screen place-items-center bg-background"><div className="rounded-xl border border-border bg-card p-8 text-center"><h1 className="font-display text-lg font-semibold">Portal unavailable</h1><p className="mt-2 text-sm text-muted-foreground">{error}</p></div></div>;
  }
  if (!summary) return <div className="grid min-h-screen place-items-center text-sm text-muted-foreground">Loading…</div>;

  return (
    <div className="min-h-screen bg-background p-6 text-foreground">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="rounded-xl border border-border bg-card p-6">
          <h1 className="font-display text-2xl font-semibold">Welcome, {summary.contact?.name || "Client"}</h1>
          <p className="text-sm text-muted-foreground">{summary.contact?.email}</p>
        </header>

        <section className="rounded-xl border border-border bg-card p-6">
          <h2 className="font-display text-lg font-semibold">Next appointment</h2>
          {summary.nextAppointment ? (
            <div className="mt-2 text-sm">
              <div className="font-medium">{summary.nextAppointment.title || "Appointment"}</div>
              <div className="text-muted-foreground">{summary.nextAppointment.start_at && new Date(summary.nextAppointment.start_at).toLocaleString()}</div>
            </div>
          ) : <div className="mt-2 text-sm text-muted-foreground">None scheduled.</div>}
        </section>

        <section className="rounded-xl border border-border bg-card p-6">
          <h2 className="font-display text-lg font-semibold">Invoices</h2>
          {invoices.length === 0 ? (
            <div className="mt-2 text-sm text-muted-foreground">No invoices.</div>
          ) : (
            <ul className="mt-3 divide-y divide-border">
              {invoices.map((i) => (
                <li key={i.id} className="flex items-center justify-between py-3">
                  <div>
                    <div className="font-mono text-sm">{i.number || i.id.slice(0, 8)}</div>
                    <div className="text-xs text-muted-foreground">{i.currency} {(i.amount_cents / 100).toFixed(2)} • {i.status}</div>
                  </div>
                  {i.payment_url && i.status !== "paid" && (
                    <a href={i.payment_url} className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground">Pay</a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card p-6">
          <h2 className="font-display text-lg font-semibold">Recent conversations</h2>
          {conversations.length === 0 ? (
            <div className="mt-2 text-sm text-muted-foreground">No messages yet.</div>
          ) : (
            <ul className="mt-3 space-y-2 text-sm">
              {conversations.map((c) => (
                <li key={c.id} className="rounded-md border border-border p-3">
                  <div className="text-xs uppercase tracking-wide text-muted-foreground">{c.channel}</div>
                  <div className="mt-1 line-clamp-2">{c.last_message || "—"}</div>
                  {c.last_message_at && <div className="mt-1 text-xs text-muted-foreground">{new Date(c.last_message_at).toLocaleString()}</div>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
