import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { STAGES } from "./stages";
import { BILLING_FIELDS, LEAD_FORMS, detailsSchema, pickFields } from "./client-details";

export const listContacts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("contacts").select("*").eq("owner_id", context.userId).order("updated_at", { ascending: false }).limit(500);
    if (error) throw new Error(error.message);
    return { contacts: data ?? [] };
  });

const FOLLOWUPS = ["none", "scheduled", "in_progress", "completed", "stopped"] as const;

export const updateContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    id: z.string().uuid(),
    name: z.string().max(120).optional().nullable(),
    email: z.string().email().max(200).optional().nullable(),
    tags: z.array(z.string().max(40)).max(20).optional(),
    qualification: z.enum(["new", "qualified", "unqualified", "customer"]).optional(),
    lead_score: z.number().int().min(0).max(100).optional(),
    notes: z.string().max(4000).optional().nullable(),
    lead_stage: z.enum(STAGES).optional(),
    lead_source: z.string().max(80).optional().nullable(),
    campaign_name: z.string().max(120).optional().nullable(),
    service_interest: z.string().max(200).optional().nullable(),
    followup_stage: z.enum(FOLLOWUPS).optional(),
    next_followup_at: z.string().datetime().optional().nullable(),
    deal_value: z.number().min(0).max(10_000_000).optional().nullable(),
    lead_priority: z.enum(["low", "normal", "high", "vip"]).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { id, ...patch } = data;
    const { data: before } = await context.supabase.from("contacts")
      .select("lead_stage").eq("id", id).eq("owner_id", context.userId).maybeSingle();
    if (!before) throw new Error("Lead not found");
    const { error } = await context.supabase.from("contacts").update(patch).eq("id", id).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    if (patch.lead_stage) {
      const { onStageChanged } = await import("./accounting.server");
      await onStageChanged(context.userId, id, before.lead_stage ?? null, patch.lead_stage);
    }
    // log activity
    await context.supabase.from("lead_activities").insert({
      owner_id: context.userId, contact_id: id, activity_type: "contact_updated",
      description: "Contact details updated", metadata: patch,
    });
    return { ok: true };
  });

export const updateContactDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => detailsSchema.extend({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: row, error: readError } = await context.supabase.from("contacts")
      .select("lead_data").eq("id", data.id).eq("owner_id", context.userId).maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!row) throw new Error("Lead not found");
    const form = data.form && LEAD_FORMS[data.form] ? data.form : "general";
    const { error } = await context.supabase.from("contacts").update({
      company_name: data.company_name || null,
      lead_data: {
        ...((row.lead_data as Record<string, any>) ?? {}),
        billing: pickFields(BILLING_FIELDS, data.billing),
        form,
        details: pickFields(LEAD_FORMS[form].fields, data.details),
        custom: data.custom ?? [],
      },
    }).eq("id", data.id).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const setFollowupsEnabled = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    contact_ids: z.array(z.string().uuid()).min(1).max(500),
    enabled: z.boolean(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const patch: Record<string, any> = { followups_enabled: data.enabled };
    // When pausing, also clear any pending nurture schedule so cron won't
    // pick it up the moment it's re-enabled with a stale timestamp.
    if (!data.enabled) {
      patch.next_followup_at = null;
      patch.followup_stage = "stopped";
    }
    const { error } = await context.supabase
      .from("contacts").update(patch as any)
      .in("id", data.contact_ids).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    for (const id of data.contact_ids) {
      await context.supabase.from("lead_activities").insert({
        owner_id: context.userId, contact_id: id,
        activity_type: data.enabled ? "followups_resumed" : "followups_paused",
        description: data.enabled ? "Automated follow-ups resumed" : "Automated follow-ups paused",
        metadata: {},
      });
    }
    return { ok: true, updated: data.contact_ids.length };
  });

export const getContactDetail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const [contactRes, activitiesRes, convosRes, remindersRes] = await Promise.all([
      context.supabase.from("contacts").select("*").eq("id", data.id).eq("owner_id", context.userId).maybeSingle(),
      context.supabase.from("lead_activities").select("*").eq("contact_id", data.id).order("created_at", { ascending: false }).limit(50),
      context.supabase.from("conversations").select("id, channel, last_message_at, last_message_preview, status, mode").eq("contact_id", data.id).order("last_message_at", { ascending: false }).limit(10),
      context.supabase.from("lead_reminders").select("*").eq("contact_id", data.id).order("due_at", { ascending: true }).limit(20),
    ]);
    if (contactRes.error) throw new Error(contactRes.error.message);
    if (!contactRes.data) throw new Error("Contact not found");
    return {
      contact: contactRes.data,
      activities: activitiesRes.data ?? [],
      conversations: convosRes.data ?? [],
      reminders: remindersRes.data ?? [],
    };
  });

export const quickContactAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    contact_id: z.string().uuid(),
    action: z.enum(["mark_contacted", "mark_qualified", "mark_booked", "mark_lost", "schedule_followup"]),
    followup_hours: z.number().int().min(1).max(24 * 30).optional(),
    note: z.string().max(500).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const now = new Date().toISOString();
    const patch: Record<string, any> = { last_contacted_at: now };
    let description = "";
    if (data.action === "mark_contacted") { patch.lead_stage = "contacted"; description = "Marked as contacted"; }
    if (data.action === "mark_qualified") { patch.lead_stage = "qualified"; patch.qualification = "qualified"; description = "Marked qualified"; }
    if (data.action === "mark_booked") { patch.lead_stage = "won"; description = "Marked as won"; }
    if (data.action === "mark_lost") { patch.lead_stage = "lost"; patch.qualification = "unqualified"; description = "Marked as lost"; }
    if (data.action === "schedule_followup") {
      const hours = data.followup_hours ?? 24;
      const due = new Date(Date.now() + hours * 3600_000).toISOString();
      patch.next_followup_at = due;
      patch.followup_stage = "scheduled";
      description = `Follow-up scheduled in ${hours}h`;
      await context.supabase.from("lead_reminders").insert({
        owner_id: context.userId, contact_id: data.contact_id, title: data.note || `Follow up`,
        note: data.note || null, due_at: due, status: "pending",
      });
    }

    const { data: before } = await context.supabase.from("contacts")
      .select("lead_stage").eq("id", data.contact_id).eq("owner_id", context.userId).maybeSingle();
    if (!before) throw new Error("Lead not found");
    const { error } = await context.supabase.from("contacts").update(patch as any).eq("id", data.contact_id).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    if (patch.lead_stage) {
      const { onStageChanged } = await import("./accounting.server");
      await onStageChanged(context.userId, data.contact_id, before.lead_stage ?? null, patch.lead_stage);
    }

    await context.supabase.from("lead_activities").insert({
      owner_id: context.userId, contact_id: data.contact_id, activity_type: data.action,
      description: data.note ? `${description} — ${data.note}` : description, metadata: patch,
    });
    return { ok: true };
  });
