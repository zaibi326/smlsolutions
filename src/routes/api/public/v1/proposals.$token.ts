// Public proposal viewer + sign endpoint.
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
          .select("title, content_md, status, amount_cents, currency, signed_at, signer_name, sent_at")
          .eq("public_token", token)
          .maybeSingle();
        if (error || !data) return json({ error: "not found" }, { status: 404 });
        await markProposalViewed(token).catch(() => {});
        return json({ proposal: data });
      },
      POST: async ({ request, params }) => {
        const token = String(params.token);
        const body = (await request.json().catch(() => ({}))) as { signer_name?: string; honeypot?: string };
        if (body.honeypot) return json({ ok: true });
        if (!body.signer_name) return json({ error: "signer_name required" }, { status: 400 });
        const ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for") ?? "";
        try {
          const r = await signProposal(token, body.signer_name, ip.split(",")[0].trim());
          return json(r);
        } catch (e) {
          return json({ error: (e as Error).message }, { status: 400 });
        }
      },
    },
  },
});
