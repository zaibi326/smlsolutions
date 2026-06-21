// Diagnostics: verify Meta WhatsApp + Twilio + STT credentials per workspace.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const runProviderDiagnostics = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data: settings } = await supabase
      .from("whatsapp_settings").select("*").eq("owner_id", userId).maybeSingle();
    const s: any = settings || {};
    const out: any = { meta: null, twilio: null, stt: null };

    // ---- Meta
    if (s.meta_access_token && s.meta_phone_number_id) {
      const { verifyMetaCredentials } = await import("./ai.server");
      const v = await verifyMetaCredentials({
        accessToken: s.meta_access_token, phoneNumberId: s.meta_phone_number_id,
      });
      out.meta = {
        configured: true,
        ok: v.ok,
        reason: v.reason || null,
        code: v.code || null,
        phone: v.display_phone_number || null,
        verified_name: v.verified_name || null,
        webhook_verified: !!s.meta_webhook_verify_token,
      };
    } else {
      out.meta = { configured: false, reason: "meta_access_token or meta_phone_number_id not set" };
    }

    // ---- Twilio (ping account resource)
    const sid = s.twilio_wa_account_sid || s.twilio_account_sid;
    const tok = s.twilio_wa_auth_token  || s.twilio_auth_token;
    if (sid && tok) {
      try {
        const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}.json`, {
          headers: { Authorization: "Basic " + btoa(`${sid}:${tok}`) },
        });
        const j: any = await r.json().catch(() => ({}));
        out.twilio = r.ok
          ? { configured: true, ok: true, friendly_name: j.friendly_name, status: j.status }
          : { configured: true, ok: false, reason: j?.message || `HTTP ${r.status}`, code: j?.code || null };
      } catch (e) {
        out.twilio = { configured: true, ok: false, reason: (e as Error).message };
      }
    } else {
      out.twilio = { configured: false, reason: "twilio account_sid / auth_token not set" };
    }

    // ---- STT: just confirm LOVABLE_API_KEY is present (server-side)
    out.stt = {
      configured: !!process.env.LOVABLE_API_KEY,
      provider: "lovable-ai-gateway",
      stt_model: "openai/gpt-4o-mini-transcribe",
    };

    return out;
  });
