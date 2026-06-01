// Token-scoped client portal API: summary | messages | invoices.
import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

function json(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
}

async function loadToken(token: string) {
  if (!token || token.length < 16) return null;
  const { data } = await supabaseAdmin
    .from("client_portal_tokens").select("*").eq("token", token).maybeSingle();
  if (!data) return null;
  if (data.expires_at && new Date(data.expires_at) < new Date()) return null;
  return data;
}

export const Route = createFileRoute("/api/public/portal/$token/$resource")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const t = await loadToken(String(params.token));
        if (!t) return json({ error: "invalid or expired token" }, { status: 401 });
        const resource = String(params.resource);
        if (!t.scopes.includes(resource)) return json({ error: "scope denied" }, { status: 403 });

        await supabaseAdmin.from("client_portal_tokens")
          .update({ last_viewed_at: new Date().toISOString() }).eq("token", t.token);

        if (resource === "summary") {
          const { data: contact } = await supabaseAdmin
            .from("contacts").select("name, email, phone, lead_stage, company").eq("id", t.contact_id).maybeSingle();
          const { data: nextAppt } = await supabaseAdmin
            .from("appointments").select("title, start_at, status")
            .eq("contact_id", t.contact_id).gte("start_at", new Date().toISOString())
            .order("start_at", { ascending: true }).limit(1).maybeSingle();
          const { count: openInv } = await supabaseAdmin
            .from("invoices").select("id", { count: "exact", head: true })
            .eq("contact_id", t.contact_id).eq("status", "sent");
          return json({ contact, nextAppointment: nextAppt, openInvoices: openInv ?? 0 });
        }

        if (resource === "messages") {
          const { data: convs } = await supabaseAdmin
            .from("conversations").select("id, last_message, last_message_at, channel")
            .eq("contact_id", t.contact_id).order("last_message_at", { ascending: false }).limit(20);
          return json({ conversations: convs ?? [] });
        }

        if (resource === "invoices") {
          const { data: inv } = await supabaseAdmin
            .from("invoices").select("id, number, amount_cents, currency, status, payment_url, due_at, created_at")
            .eq("contact_id", t.contact_id).order("created_at", { ascending: false });
          return json({ invoices: inv ?? [] });
        }

        return json({ error: "unknown resource" }, { status: 404 });
      },
    },
  },
});
