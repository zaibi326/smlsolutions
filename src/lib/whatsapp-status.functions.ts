import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type WhatsAppCloudStatus = {
  configured: boolean;
  connected: boolean;
  status: "CONNECTED" | "PENDING" | "NOT_CONFIGURED" | "ERROR";
  phone_number_id: string | null;
  waba_id: string | null;
  display_phone_number: string | null;
  verified_name: string | null;
  code_verification_status: string | null;
  quality_rating: string | null;
  platform_type: string | null;
  webhook_subscribed: boolean | null;
  last_tested_at: string | null;
  last_inbound_at: string | null;
  last_error: string | null;
  checked_at: string;
};

export const getWhatsAppCloudStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<WhatsAppCloudStatus> => {
    const { supabase, userId } = context;
    const { data: s } = await supabase
      .from("whatsapp_settings")
      .select("*")
      .eq("owner_id", userId)
      .maybeSingle();

    const base = {
      phone_number_id: s?.meta_phone_number_id ?? null,
      waba_id: s?.meta_business_account_id ?? null,
      last_tested_at: s?.meta_last_tested_at ?? null,
      last_inbound_at: s?.meta_last_inbound_at ?? null,
      last_error: s?.meta_last_error ?? null,
      display_phone_number: null,
      verified_name: null,
      code_verification_status: null,
      quality_rating: null,
      platform_type: null,
      webhook_subscribed: null as boolean | null,
      checked_at: new Date().toISOString(),
    };

    const token = s?.meta_access_token;
    const phoneId = s?.meta_phone_number_id;
    const wabaId = s?.meta_business_account_id;

    if (!token || !phoneId) {
      return { ...base, configured: false, connected: false, status: "NOT_CONFIGURED" };
    }

    try {
      const r = await fetch(
        `https://graph.facebook.com/v20.0/${phoneId}?fields=display_phone_number,verified_name,code_verification_status,quality_rating,platform_type,status`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const body: any = await r.json();
      if (!r.ok) {
        return {
          ...base,
          configured: true,
          connected: false,
          status: "ERROR",
          last_error: body?.error?.message ?? `HTTP ${r.status}`,
        };
      }

      let webhook_subscribed: boolean | null = null;
      if (wabaId) {
        try {
          const sub = await fetch(
            `https://graph.facebook.com/v20.0/${wabaId}/subscribed_apps`,
            { headers: { Authorization: `Bearer ${token}` } },
          );
          const subJson: any = await sub.json();
          if (sub.ok && Array.isArray(subJson?.data)) {
            webhook_subscribed = subJson.data.some((a: any) =>
              (a.subscribed_fields ?? []).includes("messages"),
            );
          }
        } catch {
          webhook_subscribed = null;
        }
      }

      const numberStatus: string | undefined = body.status;
      const codeStatus: string | undefined = body.code_verification_status;
      const connected =
        (numberStatus === "CONNECTED" || !numberStatus) &&
        (codeStatus === "VERIFIED" || !codeStatus);

      return {
        ...base,
        configured: true,
        connected,
        status: connected ? "CONNECTED" : "PENDING",
        display_phone_number: body.display_phone_number ?? null,
        verified_name: body.verified_name ?? null,
        code_verification_status: codeStatus ?? null,
        quality_rating: body.quality_rating ?? null,
        platform_type: body.platform_type ?? null,
        webhook_subscribed,
      };
    } catch (e: any) {
      return {
        ...base,
        configured: true,
        connected: false,
        status: "ERROR",
        last_error: e?.message ?? "Request failed",
      };
    }
  });
