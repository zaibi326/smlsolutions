// UI-facing server functions for the Lovable WhatsApp Business connector.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getConnectorStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data: row } = await supabase
      .from("whatsapp_settings")
      .select(
        "connector_enabled, connector_phone_number_id, connector_display_phone_number, connector_waba_id, connector_status, connector_last_error, connector_last_tested_at, connector_last_inbound_at",
      )
      .eq("owner_id", userId)
      .maybeSingle();

    const linked = !!process.env.WHATSAPP_API_KEY;
    let phone: any = null;
    let error: string | null = null;
    if (linked) {
      try {
        const { getConnectorPhoneNumber } = await import("./whatsapp-connector.server");
        phone = await getConnectorPhoneNumber();
      } catch (e) {
        error = (e as Error).message;
      }
    }
    return { linked, settings: row ?? null, phone, error };
  });

export const setConnectorEnabled = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ enabled: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await supabase
      .from("whatsapp_settings")
      .update({ connector_enabled: data.enabled })
      .eq("owner_id", userId);
    return { ok: true };
  });

/** Pull the connected number from Meta and store it, so the webhook can route to this workspace. */
export const testConnector = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    try {
      const { getConnectorPhoneNumber } = await import("./whatsapp-connector.server");
      const p: any = await getConnectorPhoneNumber();
      await supabase
        .from("whatsapp_settings")
        .update({
          connector_phone_number_id: p?.id ?? null,
          connector_display_phone_number: p?.display_phone_number ?? null,
          connector_status: "connected",
          connector_last_error: null,
          connector_last_tested_at: new Date().toISOString(),
        })
        .eq("owner_id", userId);
      return { ok: true as const, phone: p };
    } catch (e) {
      await supabase
        .from("whatsapp_settings")
        .update({
          connector_status: "invalid",
          connector_last_error: (e as Error).message,
          connector_last_tested_at: new Date().toISOString(),
        })
        .eq("owner_id", userId);
      return { ok: false as const, error: (e as Error).message };
    }
  });

export const sendConnectorTestMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ to: z.string().min(6).max(30), body: z.string().min(1).max(1000) }).parse(d))
  .handler(async ({ data }) => {
    const { sendConnectorWhatsApp } = await import("./whatsapp-connector.server");
    return await sendConnectorWhatsApp({ to: data.to, body: data.body });
  });
