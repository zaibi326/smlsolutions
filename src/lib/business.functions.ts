import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getBusinessProfile = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("business_profiles")
      .select("*")
      .eq("owner_id", context.userId)
      .maybeSingle();
    return { profile: data };
  });

const str = (max: number) => z.string().trim().max(max).optional().nullable();

const schema = z.object({
  business_name: str(120),
  industry: str(120),
  tagline: str(200),
  description: str(2000),
  services: str(4000),
  pricing: str(4000),
  faqs: str(6000),
  working_hours: str(500),
  timezone: str(80),
  support_email: z.string().trim().email().max(255).optional().nullable().or(z.literal("")),
  phone: str(40),
  website: str(255),
  social_links: z.record(z.string().max(40), z.string().max(255)).optional(),
  ai_tone: z.string().min(1).max(40),
  ai_language: z.string().min(1).max(40),
  ai_greeting: str(500),
  ai_sales_style: z.string().min(1).max(40),
  ai_response_style: z.string().min(1).max(40),
  ai_forbidden_topics: str(2000),
  ai_extra_instructions: str(4000),
  escalation_webhook_url: z.string().trim().url().max(500).optional().nullable().or(z.literal("")),
  default_currency: z.string().trim().max(8).optional().nullable(),
  default_tax_rate: z.number().min(0).max(100).optional().nullable(),
  notification_prefs: z.object({
    email_new_lead: z.boolean().optional(),
    email_hot_lead: z.boolean().optional(),
    email_appointment: z.boolean().optional(),
    email_escalation: z.boolean().optional(),
    inapp_all: z.boolean().optional(),
  }).partial().optional(),
});

export const saveBusinessProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => schema.parse(d))
  .handler(async ({ data, context }) => {
    const payload = { ...data, owner_id: context.userId, social_links: data.social_links ?? {} };
    const { error } = await context.supabase
      .from("business_profiles")
      .upsert(payload, { onConflict: "owner_id" });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const testEscalationWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ url: z.string().trim().url().max(500) }).parse(d))
  .handler(async ({ data }) => {
    const text = `✅ *SML Solutions SLA digest test* — webhook is wired correctly. You'll receive stalled-lead summaries here.`;
    const started = Date.now();
    try {
      const res = await fetch(data.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const body = await res.text().catch(() => "");
      return {
        ok: res.ok,
        status: res.status,
        statusText: res.statusText,
        ms: Date.now() - started,
        responsePreview: body.slice(0, 240),
      };
    } catch (e: any) {
      return { ok: false, status: 0, statusText: "Network error", ms: Date.now() - started, responsePreview: e?.message ?? "fetch failed" };
    }
  });

