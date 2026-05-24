import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    let { data } = await supabase.from("whatsapp_settings").select("*").eq("owner_id", userId).maybeSingle();
    if (!data) {
      const { data: created } = await supabase.from("whatsapp_settings").insert({ owner_id: userId }).select("*").single();
      data = created;
    }
    return { settings: data };
  });

export const saveSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    provider: z.enum(["twilio", "meta"]),
    twilio_phone_number: z.string().max(40).optional().nullable(),
    meta_phone_number_id: z.string().max(80).optional().nullable(),
    meta_business_account_id: z.string().max(80).optional().nullable(),
    webhook_verify_token: z.string().max(120).optional().nullable(),
    ai_voice_replies: z.boolean().optional(),
    is_connected: z.boolean().optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("whatsapp_settings").update(data).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
