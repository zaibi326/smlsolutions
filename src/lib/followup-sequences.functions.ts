import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const stepSchema = z.object({
  delay_hours: z.number().min(1).max(720),
  channel: z.enum(["whatsapp", "email", "sms"]),
  message: z.string().min(1).max(2000),
});

export type FollowupStep = z.infer<typeof stepSchema>;

export const listSequences = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("followup_sequences")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return { sequences: data ?? [] };
  });

export const upsertSequence = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    id: z.string().uuid().optional(),
    name: z.string().min(1).max(100),
    trigger_stage: z.enum(["new", "contacted", "qualified", "proposal"]),
    steps: z.array(stepSchema).min(1).max(10),
    is_active: z.boolean().default(true),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const row = { ...data, owner_id: context.userId };
    const { error } = data.id
      ? await context.supabase.from("followup_sequences").update(row).eq("id", data.id).eq("owner_id", context.userId)
      : await context.supabase.from("followup_sequences").insert(row);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteSequence = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("followup_sequences")
      .delete().eq("id", data.id).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const DEFAULT_SEQUENCE_STEPS: FollowupStep[] = [
  { delay_hours: 24, channel: "whatsapp", message: "Hi {{name}}, just following up — did you get a chance to look at our offer?" },
  { delay_hours: 72, channel: "whatsapp", message: "Hi {{name}}, sharing a quick reminder. Would a 15-min call this week help?" },
  { delay_hours: 168, channel: "email", message: "Hi {{name}}, last check-in from our side. Reply STOP if you'd like us to stop following up." },
];
