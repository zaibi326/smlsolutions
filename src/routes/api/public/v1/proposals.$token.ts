// Public proposal viewer + sign/accept/reject endpoint.
import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { signProposal, markProposalViewed } from "@/lib/esign.server";

function json(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
}

export const Route = createFileRoute("/api/public/v1/proposals/$token")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const token = String(params.token);
        if (!token || token.length < 16) return json({ error: "invalid token" }, { status: 400 });
        const { data, error } = await supabaseAdmin
          .from("proposals")
          .select("id, title, content_md, status, amount_cents, currency, signed_at, signer_name, sent_at, viewed_at")
          .eq("public_token", token)
          .maybeSingle();
        if (error || !data) return json({ error: "not found" }, { status: 404 });
        await markProposalViewed(token).catch(() => {});
        return json({ proposal: data });
      },
      POST: async ({ request, params }) => {
        const token = String(params.token);
        const body = (await request.json().catch(() => ({}))) as {
          action?: "accept" | "reject";
          signer_name?: string;
          reason?: string;
          honeypot?: string;
        };
        if (body.honeypot) return json({ ok: true });
        const ip = (request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
        const action = body.action ?? "accept";

        try {
          if (action === "reject") {
            const { data: p } = await supabaseAdmin
              .from("proposals")
              .select("id, owner_id, contact_id, title, status")
              .eq("public_token", token)
              .maybeSingle();
            if (!p) return json({ error: "not found" }, { status: 404 });
            if (p.status === "rejected") return json({ ok: true, alreadyRejected: true });
            await supabaseAdmin.from("proposals").update({ status: "rejected" }).eq("id", p.id);
            try {
              const { onProposalRejected } = await import("@/lib/crm-automation.server");
              await onProposalRejected(p.id, body.reason ?? null);
            } catch (e) { console.error("[crm-automation] onProposalRejected failed", e); }
            return json({ ok: true });
          }

          // accept / sign
          if (!body.signer_name) return json({ error: "signer_name required" }, { status: 400 });
          const r = await signProposal(token, body.signer_name, ip);
          return json(r);
        } catch (e) {
          return json({ error: (e as Error).message }, { status: 400 });
        }
      },
    },
  },
});
