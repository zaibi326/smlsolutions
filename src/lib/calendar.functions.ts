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
    // Auto-confirmation: email + WhatsApp + SMS + ICS invite (new appointments only)
    if (saved && !id) {
      const when = saved.scheduled_at ? new Date(saved.scheduled_at).toLocaleString() : "TBD";
      const greeting = `Hi ${saved.customer_name || "there"}`;
      const line = `Your ${saved.title || "appointment"} is confirmed for ${when}.`;
      const link = saved.external_url ? `\nJoin link: ${saved.external_url}` : "";
      const smsBody = `${greeting}! ${line}${link}`;

      // Build ICS calendar invite (only when we have a scheduled time)
      let ics: string | null = null;
      if (saved.scheduled_at) {
        const start = new Date(saved.scheduled_at);
        const end = new Date(start.getTime() + ((saved.duration_minutes || 30) * 60000));
        const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
        const uid = `${saved.id}@sml-solutions`;
        ics = [
          "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SML Solutions//EN", "METHOD:REQUEST",
          "BEGIN:VEVENT",
          `UID:${uid}`,
          `DTSTAMP:${fmt(new Date())}`,
          `DTSTART:${fmt(start)}`,
          `DTEND:${fmt(end)}`,
          `SUMMARY:${(saved.title || "Appointment").replace(/\n/g, " ")}`,
          `DESCRIPTION:${(saved.notes || line).replace(/\n/g, "\\n")}`,
          saved.external_url ? `URL:${saved.external_url}` : "",
          saved.customer_email ? `ATTENDEE;CN=${saved.customer_name || ""};RSVP=TRUE:mailto:${saved.customer_email}` : "",
          "END:VEVENT", "END:VCALENDAR",
        ].filter(Boolean).join("\r\n");
      }

      // ---- CUSTOMER notifications ----
      if (saved.customer_email) {
        try {
          const { sendOwnerEmail } = await import("@/lib/email-sender.server");
          await sendOwnerEmail(context.userId, saved.customer_email, `Appointment confirmed: ${saved.title || "meeting"}`, {
            text: `${greeting},\n\n${line}${link}\n\nSee you then!`,
            icalEvent: ics ? { method: "REQUEST", content: ics } : undefined,
            attachments: ics ? [{ filename: "invite.ics", content: ics, contentType: "text/calendar; method=REQUEST" }] : undefined,
          });
        } catch (e) { console.error("[appt] customer email failed:", e); }
      }
      if (saved.customer_phone) {
        try {
          const { sendOwnerWhatsApp } = await import("@/lib/whatsapp-sender.server");
          await sendOwnerWhatsApp(context.userId, saved.customer_phone, smsBody);
        } catch (e) { console.error("[appt] customer WhatsApp failed:", e); }
        try {
          const { sendOwnerSms, isSmsConfigured } = await import("@/lib/sms-sender.server");
          if (await isSmsConfigured(context.userId)) {
            await sendOwnerSms(context.userId, saved.customer_phone, smsBody);
          }
        } catch (e) { console.error("[appt] customer SMS failed:", e); }
      }

      // ---- SALESPERSON (owner) notifications ----
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: biz } = await supabaseAdmin.from("business_profiles")
          .select("support_email, phone").eq("owner_id", context.userId).maybeSingle();
        let ownerEmail = biz?.support_email || null;
        if (!ownerEmail) {
          const { data: u } = await supabaseAdmin.auth.admin.getUserById(context.userId);
          ownerEmail = u?.user?.email || null;
        }
        const ownerPhone = biz?.phone || null;
        const ownerMsg = `New booking: ${saved.customer_name || saved.customer_phone || saved.customer_email || "customer"} — ${saved.title || "appointment"} at ${when}.${link}`;
        if (ownerEmail) {
          const { sendOwnerEmail } = await import("@/lib/email-sender.server");
          await sendOwnerEmail(context.userId, ownerEmail, `New appointment booked: ${saved.title || "meeting"}`, {
            text: ownerMsg,
            icalEvent: ics ? { method: "REQUEST", content: ics } : undefined,
            attachments: ics ? [{ filename: "invite.ics", content: ics, contentType: "text/calendar; method=REQUEST" }] : undefined,
          });
        }
        if (ownerPhone) {
          try {
            const { sendOwnerWhatsApp } = await import("@/lib/whatsapp-sender.server");
            await sendOwnerWhatsApp(context.userId, ownerPhone, ownerMsg);
          } catch (e) { console.error("[appt] owner WhatsApp failed:", e); }
          try {
            const { sendOwnerSms, isSmsConfigured } = await import("@/lib/sms-sender.server");
            if (await isSmsConfigured(context.userId)) {
              await sendOwnerSms(context.userId, ownerPhone, ownerMsg);
            }
          } catch (e) { console.error("[appt] owner SMS failed:", e); }
        }
      } catch (e) { console.error("[appt] owner notification failed:", e); }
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
