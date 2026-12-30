// Stripe webhook receiver. Refuses every request until STRIPE_WEBHOOK_SECRET is
// set, because an unsigned event could mark any invoice as paid.
import { createFileRoute } from "@tanstack/react-router";
import { markInvoicePaidFromWebhook } from "@/lib/payments.server";
import { emitNotification } from "@/lib/notifications.server";
import { emitEvent } from "@/lib/webhooks-out.server";
import { createHmac, timingSafeEqual } from "crypto";

function verifyStripeSig(payload: string, sigHeader: string | null, secret: string): boolean {
  if (!sigHeader) return false;
  const parts = Object.fromEntries(sigHeader.split(",").map((p) => p.split("=")));
  const t = parts.t;
  const v1 = parts.v1;
  if (!t || !v1) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
  try {
    return timingSafeEqual(Buffer.from(expected), Buffer.from(v1));
  } catch { return false; }
}

export const Route = createFileRoute("/api/public/hooks/stripe-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const body = await request.text();
        const secret = process.env.STRIPE_WEBHOOK_SECRET;
        const sig = request.headers.get("stripe-signature");
        if (!secret) return new Response("stripe webhook not configured", { status: 503 });
        if (!verifyStripeSig(body, sig, secret)) {
          return new Response("invalid signature", { status: 401 });
        }
        let event: { type: string; data: { object: Record<string, unknown> } };
        try { event = JSON.parse(body); } catch { return new Response("bad json", { status: 400 }); }

        if (event.type === "checkout.session.completed") {
          const s = event.data.object as { id: string; payment_intent?: string };
          const r = await markInvoicePaidFromWebhook(s.id, s.payment_intent);
          if (r.ok && r.ownerId) {
            await emitNotification({
              ownerId: r.ownerId,
              type: "system",
              title: "Payment received",
              body: `Invoice ${r.invoiceId} paid`,
            }).catch(() => {});
            await emitEvent(r.ownerId, "payment.received" as never, { invoiceId: r.invoiceId }).catch(() => {});
          }
        }
        return new Response("ok");
      },
    },
  },
});
