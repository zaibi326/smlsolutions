// Meta Lead Ads webhook. Verifies X-Hub-Signature-256, fetches the lead via Graph API,
// and creates a contact + workflow trigger in the matching workspace.
import { createFileRoute } from "@tanstack/react-router";
import { createHmac, timingSafeEqual } from "crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

function verifySig(body: string, header: string | null, secret: string): boolean {
  if (!header || !header.startsWith("sha256=")) return false;
  const expected = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
  try {
    return timingSafeEqual(Buffer.from(header), Buffer.from(expected));
  } catch { return false; }
}

async function fetchLead(leadgenId: string, pageAccessToken: string) {
  const res = await fetch(`https://graph.facebook.com/v20.0/${leadgenId}?access_token=${pageAccessToken}`);
  if (!res.ok) throw new Error(`Graph API ${res.status}`);
  return res.json();
}

export const Route = createFileRoute("/api/public/hooks/meta-lead-ads")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const mode = url.searchParams.get("hub.mode");
        const token = url.searchParams.get("hub.verify_token");
        const challenge = url.searchParams.get("hub.challenge");
        const expected = process.env.META_LEAD_ADS_VERIFY_TOKEN ?? "inboxly-leadads";
        if (mode === "subscribe" && token === expected) {
          return new Response(challenge ?? "", { status: 200 });
        }
        return new Response("forbidden", { status: 403 });
      },
      POST: async ({ request }) => {
        const secret = process.env.META_APP_SECRET;
        const body = await request.text();
        if (secret && !verifySig(body, request.headers.get("x-hub-signature-256"), secret)) {
          return new Response("invalid signature", { status: 401 });
        }
        let payload: any;
        try { payload = JSON.parse(body); } catch { return new Response("bad json", { status: 400 }); }
        const created: string[] = [];
        for (const entry of payload.entry ?? []) {
          const pageId = entry.id;
          // Look up workspace by FB page id
          const { data: ms } = await supabaseAdmin
            .from("meta_messaging_settings")
            .select("owner_id, fb_page_access_token")
            .eq("fb_page_id", pageId).maybeSingle();
          if (!ms?.owner_id || !ms.fb_page_access_token) continue;
          for (const change of entry.changes ?? []) {
            if (change.field !== "leadgen") continue;
            const leadgenId = change.value?.leadgen_id;
            const campaignName = change.value?.ad_id ?? change.value?.form_id ?? null;
            if (!leadgenId) continue;
            try {
              const lead = await fetchLead(leadgenId, ms.fb_page_access_token);
              const fields: Record<string, string> = {};
              for (const f of lead.field_data ?? []) fields[f.name] = (f.values ?? [])[0] ?? "";
              const phone = fields.phone_number ?? fields.phone ?? "";
              if (!phone) continue;
              await supabaseAdmin.from("contacts").upsert({
                owner_id: ms.owner_id,
                phone,
                name: fields.full_name ?? fields.first_name ?? null,
                email: fields.email ?? null,
                lead_source: "meta_lead_ads",
                lead_source_at: new Date().toISOString(),
                campaign_name: campaignName,
                channel: "facebook",
                lead_stage: "new",
              }, { onConflict: "owner_id,phone" as any });
              created.push(leadgenId);
            } catch (e) {
              console.error("meta-lead-ads fetch failed", e);
            }
          }
        }
        return Response.json({ ok: true, created: created.length });
      },
    },
  },
});
