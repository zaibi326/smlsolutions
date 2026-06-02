import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type HealthRow = {
  provider: string;
  label: string;
  connected: boolean;
  status: string;
  last_tested_at: string | null;
  last_inbound_at: string | null;
  last_error: string | null;
};

export const getIntegrationHealth = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ rows: HealthRow[] }> => {
    const { supabase, userId } = context;
    const [wa, meta, integ, google] = await Promise.all([
      supabase.from("whatsapp_settings").select("*").eq("owner_id", userId).maybeSingle(),
      supabase.from("meta_messaging_settings").select("*").eq("owner_id", userId).maybeSingle(),
      supabase.from("integrations").select("*").eq("owner_id", userId),
      supabase.from("google_oauth_tokens").select("google_email, expires_at, updated_at").eq("owner_id", userId).maybeSingle(),
    ]);

    const rows: HealthRow[] = [];
    const w: any = wa.data;
    if (w) {
      rows.push({
        provider: "twilio_wa", label: "Twilio WhatsApp",
        connected: !!(w.twilio_wa_account_sid && w.twilio_wa_auth_token && w.twilio_wa_phone_number),
        status: w.twilio_wa_status ?? "pending",
        last_tested_at: w.twilio_wa_last_tested_at, last_inbound_at: w.twilio_last_inbound_at,
        last_error: w.twilio_wa_last_error,
      });
      rows.push({
        provider: "twilio_sms", label: "Twilio SMS",
        connected: !!(w.twilio_account_sid && w.twilio_auth_token && w.twilio_phone_number),
        status: w.twilio_status ?? "pending",
        last_tested_at: w.twilio_last_tested_at, last_inbound_at: w.twilio_last_inbound_at,
        last_error: w.twilio_last_error,
      });
      rows.push({
        provider: "meta_wa", label: "Meta WhatsApp Cloud",
        connected: !!(w.meta_access_token && w.meta_phone_number_id),
        status: w.meta_status ?? "pending",
        last_tested_at: w.meta_last_tested_at, last_inbound_at: w.meta_last_inbound_at,
        last_error: w.meta_last_error,
      });
      rows.push({
        provider: "ai", label: `AI (${w.ai_provider})`,
        connected: !!w.ai_api_key || w.ai_provider === "lovable",
        status: w.ai_status ?? "pending",
        last_tested_at: w.ai_last_tested_at, last_inbound_at: null,
        last_error: w.ai_last_error,
      });
    }

    const m: any = meta.data;
    if (m) {
      rows.push({
        provider: "meta_messenger", label: "Messenger / Instagram",
        connected: !!m.fb_page_access_token, status: m.is_connected ? "connected" : "pending",
        last_tested_at: null, last_inbound_at: m.last_inbound_at, last_error: m.last_error,
      });
    }
    for (const row of integ.data ?? []) {
      rows.push({
        provider: row.provider, label: row.provider.replace(/_/g, " "),
        connected: !!row.is_connected, status: row.status ?? "pending",
        last_tested_at: row.last_tested_at, last_inbound_at: null, last_error: row.last_error,
      });
    }
    const g: any = google.data;
    if (g) {
      rows.push({
        provider: "google_calendar", label: `Google Calendar (${g.google_email ?? "linked"})`,
        connected: true, status: "connected",
        last_tested_at: g.updated_at, last_inbound_at: null, last_error: null,
      });
    }
    return { rows };
  });
