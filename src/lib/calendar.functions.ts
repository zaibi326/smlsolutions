import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { pushAppointment, deleteCalendarEvent, pullCalendarEvents } from "@/lib/calendar-sync.server";

export const getCalendarSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("calendar_settings").select("*")
      .eq("owner_id", context.userId).maybeSingle();
    return { settings: data };
  });

const calSchema = z.object({
  provider: z.enum(["calendly", "cal.com", "google", "other"]),
  booking_url: z.string().trim().url().max(500).optional().nullable().or(z.literal("")),
  slot_minutes: z.number().int().min(5).max(480),
  booking_instructions: z.string().max(2000).optional().nullable(),
  ask_for_fields: z.string().max(500),
  auto_offer: z.boolean(),
});

export const saveCalendarSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => calSchema.parse(i))
  .handler(async ({ data, context }) => {
    const payload = { ...data, owner_id: context.userId, booking_url: data.booking_url || null };
    const { data: existing } = await context.supabase.from("calendar_settings")
      .select("id").eq("owner_id", context.userId).maybeSingle();
    if (existing) {
      await context.supabase.from("calendar_settings").update(payload).eq("id", existing.id);
    } else {
      await context.supabase.from("calendar_settings").insert(payload);
    }
    return { ok: true };
  });

export const listAppointments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase.from("appointments").select("*")
      .eq("owner_id", context.userId)
      .order("scheduled_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false }).limit(200);
    return { appointments: data ?? [] };
  });

const apptSchema = z.object({
  id: z.string().uuid().optional(),
  customer_name: z.string().max(200).optional().nullable(),
  customer_email: z.string().trim().email().max(255).optional().nullable().or(z.literal("")),
  customer_phone: z.string().max(40).optional().nullable(),
  title: z.string().max(200).optional().nullable(),
  notes: z.string().max(4000).optional().nullable(),
  scheduled_at: z.string().datetime().optional().nullable().or(z.literal("")),
  duration_minutes: z.number().int().min(5).max(480).default(30),
  status: z.enum(["requested", "confirmed", "completed", "cancelled", "no_show"]).default("requested"),
  source: z.string().max(40).default("manual"),
  external_url: z.string().url().max(500).optional().nullable().or(z.literal("")),
  contact_id: z.string().uuid().optional().nullable(),
  conversation_id: z.string().uuid().optional().nullable(),
  outcome: z.enum(["won", "lost", "needs_follow_up", "rescheduled", "no_decision"]).optional().nullable().or(z.literal("")),
  outcome_notes: z.string().max(2000).optional().nullable(),
});

export const saveAppointment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => apptSchema.parse(i))
  .handler(async ({ data, context }) => {
    const { id, ...rest } = data;
    const row = {
      ...rest,
      owner_id: context.userId,
      customer_email: rest.customer_email || null,
      external_url: rest.external_url || null,
      scheduled_at: rest.scheduled_at || null,
      outcome: rest.outcome || null,
    };
    let saved;
    if (id) {
      const { data: updated } = await context.supabase.from("appointments")
        .update(row).eq("id", id).select("*").single();
      saved = updated;
    } else {
      const { data: inserted } = await context.supabase.from("appointments")
        .insert(row).select("*").single();
      saved = inserted;
    }
    // Best-effort push to connected calendar (Google or Outlook)
    if (saved && saved.scheduled_at && saved.source !== "google_calendar" && saved.source !== "outlook_calendar") {
      const ext = await pushAppointment(context.userId, saved);
      if (ext?.external_event_id) {
        const { data: synced } = await context.supabase.from("appointments")
          .update({ external_event_id: ext.external_event_id, external_url: ext.external_url ?? null })
          .eq("id", saved.id).select("*").single();
        if (synced) saved = synced;
      }
    }
    // Auto-confirmation: email + WhatsApp (new appointments only)
    if (saved && !id) {
      const when = saved.scheduled_at ? new Date(saved.scheduled_at).toLocaleString() : "TBD";
      const greeting = `Hi ${saved.customer_name || "there"}`;
      const line = `Your ${saved.title || "appointment"} is confirmed for ${when}.`;
      const link = saved.external_url ? `\nJoin link: ${saved.external_url}` : "";
      if (saved.customer_email) {
        try {
          const { sendOwnerEmail } = await import("@/lib/email-sender.server");
          await sendOwnerEmail(context.userId, saved.customer_email, `Appointment confirmed: ${saved.title || "meeting"}`, {
            text: `${greeting},\n\n${line}${link}\n\nSee you then!`,
          });
        } catch (e) { console.error("[appt] confirmation email failed:", e); }
      }
      if (saved.customer_phone) {
        try {
          const { sendOwnerWhatsApp } = await import("@/lib/whatsapp-sender.server");
          await sendOwnerWhatsApp(context.userId, saved.customer_phone, `${greeting}! ${line}${link}`);
        } catch (e) { console.error("[appt] confirmation WhatsApp failed:", e); }
      }
    }
    return { appointment: saved };
  });

export const deleteAppointment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ id: z.string().uuid() }).parse(i))
  .handler(async ({ data, context }) => {
    const { data: appt } = await context.supabase.from("appointments")
      .select("external_event_id").eq("id", data.id).maybeSingle();
    await context.supabase.from("appointments").delete().eq("id", data.id);
    if (appt?.external_event_id) await deleteCalendarEvent(context.userId, appt.external_event_id);
    return { ok: true };
  });

export const syncCalendarNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const r = await pullCalendarEvents(context.userId);
    return r;
  });
