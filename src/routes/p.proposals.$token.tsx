import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

export const Route = createFileRoute("/p/proposals/$token")({
  head: () => ({ meta: [{ title: "Proposal" }] }),
  component: PublicProposalPage,
});

type Proposal = {
  id: string;
  title: string;
  content_md: string;
  status: "draft" | "sent" | "viewed" | "accepted" | "approved" | "signed" | "rejected";
  amount_cents: number | null;
  currency: string | null;
  signed_at: string | null;
  signer_name: string | null;
  sent_at: string | null;
  viewed_at: string | null;
};

function fmtAmount(cents: number | null, currency: string | null) {
  if (cents == null) return null;
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: currency || "USD" }).format(cents / 100);
  } catch { return `${(cents / 100).toFixed(2)} ${currency || ""}`; }
}

function PublicProposalPage() {
  const { token } = Route.useParams();
  const [p, setP] = useState<Proposal | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<null | "accept" | "reject">(null);
  const [done, setDone] = useState<"accepted" | "rejected" | null>(null);

  useEffect(() => {
    fetch(`/api/public/v1/proposals/${token}`)
      .then((r) => r.json())
      .then((d) => { if (d?.error) setErr(d.error); else setP(d.proposal); })
      .catch(() => setErr("Failed to load proposal"));
  }, [token]);

  async function submit(action: "accept" | "reject") {
    setBusy(action); setErr(null);
    try {
      const res = await fetch(`/api/public/v1/proposals/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "accept" ? { action: "accept", signer_name: name } : { action: "reject", reason }),
      });
      const d = await res.json();
      if (!res.ok || d?.error) { setErr(d?.error || "Request failed"); return; }
      setDone(action === "accept" ? "accepted" : "rejected");
    } catch { setErr("Network error"); }
    finally { setBusy(null); }
  }

  if (err && !p) return (
    <div className="grid min-h-screen place-items-center bg-background p-6">
      <div className="rounded-xl border border-border bg-card p-8 text-center max-w-md">
        <h1 className="font-display text-lg font-semibold">Proposal unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">{err}</p>
      </div>
    </div>
  );
  if (!p) return <div className="grid min-h-screen place-items-center text-sm text-muted-foreground">Loading…</div>;

  const amount = fmtAmount(p.amount_cents, p.currency);
  const finalised = done === "accepted" || done === "rejected" || ["accepted", "approved", "signed", "rejected"].includes(p.status);
  const isAccepted = done === "accepted" || ["accepted", "approved", "signed"].includes(p.status);
  const isRejected = done === "rejected" || p.status === "rejected";

  return (
    <div className="min-h-screen bg-background py-10">
      <div className="mx-auto max-w-3xl px-6">
        <div className="rounded-2xl border border-border bg-card p-8 shadow-sm">
          <div className="mb-6 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="font-display text-2xl font-semibold">{p.title}</h1>
              {amount && <p className="mt-1 text-sm text-muted-foreground">Total: <span className="font-medium text-foreground">{amount}</span></p>}
            </div>
            <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${
              isAccepted ? "bg-emerald-500/15 text-emerald-600" :
              isRejected ? "bg-red-500/15 text-red-600" :
              p.viewed_at ? "bg-blue-500/15 text-blue-600" : "bg-muted text-muted-foreground"
            }`}>
              {isAccepted ? "Accepted" : isRejected ? "Rejected" : p.viewed_at ? "Viewed" : p.status}
            </span>
          </div>

          <article className="prose prose-sm max-w-none whitespace-pre-wrap text-foreground/90">
            {p.content_md}
          </article>

          <div className="mt-8 border-t border-border pt-6">
            {finalised ? (
              <div className={`rounded-lg p-4 text-sm ${isAccepted ? "bg-emerald-500/10 text-emerald-700" : "bg-red-500/10 text-red-700"}`}>
                {isAccepted
                  ? `✓ Proposal accepted${p.signer_name ? ` by ${p.signer_name}` : ""}. We've generated your invoice and our team will be in touch shortly.`
                  : "This proposal has been rejected. Our team has been notified."}
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Your full name (to accept)</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Jane Doe"
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Reason (optional, for reject)</label>
                  <textarea
                    rows={2}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Let us know what's not working…"
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                </div>
                {err && <p className="text-sm text-red-600">{err}</p>}
                <div className="flex flex-wrap gap-3">
                  <button
                    onClick={() => submit("accept")}
                    disabled={busy !== null || name.trim().length < 2}
                    className="rounded-md bg-emerald-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {busy === "accept" ? "Accepting…" : "✓ Accept Proposal"}
                  </button>
                  <button
                    onClick={() => submit("reject")}
                    disabled={busy !== null}
                    className="rounded-md border border-red-500/40 bg-red-500/5 px-5 py-2.5 text-sm font-medium text-red-600 hover:bg-red-500/10 disabled:opacity-50"
                  >
                    {busy === "reject" ? "Rejecting…" : "✕ Reject Proposal"}
                  </button>
                </div>
                <p className="text-xs text-muted-foreground">By accepting, you agree to the terms outlined in this proposal. Your name acts as your digital signature.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
