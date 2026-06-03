// Two-way sync helpers between local appointments and Google/Outlook calendars.
// Server-only. Imported from server functions and cron hooks.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { refreshGoogleToken, refreshOutlookToken } from "@/lib/integrations.functions";

type ConnectedIntegration = {
  owner_id: string;
  provider: "google_calendar" | "outlook_calendar";
  config: Record<string, any>;
};

async function getFreshAccessToken(integ: ConnectedIntegration): Promise<string> {
  const cfg = integ.config;
  const expiresAt = cfg.access_token_expires_at ? new Date(cfg.access_token_expires_at).getTime() : 0;
  // Reuse if at least 60s left
  if (cfg.access_token && Date.now() < expiresAt - 60_000) return String(cfg.access_token);

  let access_token: string;
  let expires_in = 3600;
  if (integ.provider === "google_calendar") {
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: cfg.client_id, client_secret: cfg.client_secret,
        refresh_token: cfg.refresh_token, grant_type: "refresh_token",
      }).toString(),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error_description || j.error || "google_refresh_failed");
    access_token = j.access_token; expires_in = j.expires_in ?? 3600;
  } else {
    const tenant = cfg.tenant_id || "common";
    const r = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: cfg.client_id, client_secret: cfg.client_secret,
        refresh_token: cfg.refresh_token, grant_type: "refresh_token",
        scope: "offline_access Calendars.ReadWrite",
      }).toString(),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error_description || j.error || "outlook_refresh_failed");
    access_token = j.access_token; expires_in = j.expires_in ?? 3600;
  }

  await supabaseAdmin.from("integrations").update({
    config: {
      ...cfg,
      access_token,
      access_token_expires_at: new Date(Date.now() + expires_in * 1000).toISOString(),
    },
    status: "connected", is_connected: true, last_error: null,
    last_tested_at: new Date().toISOString(),
  }).eq("owner_id", integ.owner_id).eq("provider", integ.provider);
  return access_token;
}

export async function getCalendarIntegration(ownerId: string): Promise<ConnectedIntegration | null> {
  const { data } = await supabaseAdmin.from("integrations").select("*")
    .eq("owner_id", ownerId).in("provider", ["google_calendar", "outlook_calendar"])
    .eq("is_connected", true).maybeSingle();
  if (!data) return null;
  return data as any;
}

export async function pushAppointment(ownerId: string, appointment: any): Promise<{ external_event_id?: string; external_url?: string } | null> {
  const integ = await getCalendarIntegration(ownerId);
  if (!integ || !appointment.scheduled_at) return null;

  try {
    const token = await getFreshAccessToken(integ);
    const start = new Date(appointment.scheduled_at);
    const end = new Date(start.getTime() + (appointment.duration_minutes ?? 30) * 60_000);
    const summary = appointment.title || `Appointment with ${appointment.customer_name || appointment.customer_phone || "customer"}`;
    const description = [appointment.notes, appointment.customer_email && `Email: ${appointment.customer_email}`, appointment.customer_phone && `Phone: ${appointment.customer_phone}`].filter(Boolean).join("\n");
    const attendees = appointment.customer_email ? [{ email: appointment.customer_email }] : [];

    if (integ.provider === "google_calendar") {
      const calId = encodeURIComponent(integ.config.calendar_id || "primary");
      const url = appointment.external_event_id
        ? `https://www.googleapis.com/calendar/v3/calendars/${calId}/events/${appointment.external_event_id}`
        : `https://www.googleapis.com/calendar/v3/calendars/${calId}/events`;
      const r = await fetch(url, {
        method: appointment.external_event_id ? "PATCH" : "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          summary, description,
          start: { dateTime: start.toISOString() },
          end: { dateTime: end.toISOString() },
          attendees,
        }),
      });
      if (!r.ok) throw new Error(`google_event_${r.status}: ${(await r.text()).slice(0, 120)}`);
      const j = await r.json();
      return { external_event_id: j.id, external_url: j.htmlLink };
    } else {
      const url = appointment.external_event_id
        ? `https://graph.microsoft.com/v1.0/me/events/${appointment.external_event_id}`
        : `https://graph.microsoft.com/v1.0/me/events`;
      const r = await fetch(url, {
        method: appointment.external_event_id ? "PATCH" : "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: summary,
          body: { contentType: "Text", content: description },
          start: { dateTime: start.toISOString(), timeZone: "UTC" },
          end: { dateTime: end.toISOString(), timeZone: "UTC" },
          attendees: attendees.map((a) => ({ emailAddress: { address: a.email }, type: "required" })),
        }),
      });
      if (!r.ok) throw new Error(`outlook_event_${r.status}: ${(await r.text()).slice(0, 120)}`);
      const j = await r.json();
      return { external_event_id: j.id, external_url: j.webLink };
    }
  } catch (e: any) {
    await supabaseAdmin.from("provider_logs").insert({
      owner_id: ownerId, level: "error", source: "calendar",
      message: `Calendar push failed: ${e.message}`, metadata: { appointment_id: appointment.id },
    });
    return null;
  }
}

export async function deleteCalendarEvent(ownerId: string, externalEventId: string) {
  const integ = await getCalendarIntegration(ownerId);
  if (!integ || !externalEventId) return;
  try {
    const token = await getFreshAccessToken(integ);
    if (integ.provider === "google_calendar") {
      const calId = encodeURIComponent(integ.config.calendar_id || "primary");
      await fetch(`https://www.googleapis.com/calendar/v3/calendars/${calId}/events/${externalEventId}`, {
        method: "DELETE", headers: { Authorization: `Bearer ${token}` },
      });
    } else {
      await fetch(`https://graph.microsoft.com/v1.0/me/events/${externalEventId}`, {
        method: "DELETE", headers: { Authorization: `Bearer ${token}` },
      });
    }
  } catch { }
}

/** Pull upcoming events from the connected calendar into our appointments table. */
export async function pullCalendarEvents(ownerId: string): Promise<{ pulled: number }> {
  const integ = await getCalendarIntegration(ownerId);
  if (!integ) return { pulled: 0 };
  const token = await getFreshAccessToken(integ);

  const nowIso = new Date().toISOString();
  const horizon = new Date(Date.now() + 30 * 24 * 60 * 60_000).toISOString();
  let events: any[] = [];

  if (integ.provider === "google_calendar") {
    const calId = encodeURIComponent(integ.config.calendar_id || "primary");
    const params = new URLSearchParams({
      timeMin: nowIso, timeMax: horizon, singleEvents: "true",
      orderBy: "startTime", maxResults: "100",
    });
    const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${calId}/events?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!r.ok) throw new Error(`google_list_${r.status}`);
    const j = await r.json();
    events = (j.items ?? []).map((e: any) => ({
      external_event_id: e.id,
      title: e.summary ?? "Untitled event",
      notes: e.description ?? null,
      scheduled_at: e.start?.dateTime ?? (e.start?.date ? `${e.start.date}T09:00:00Z` : null),
      end: e.end?.dateTime ?? null,
      external_url: e.htmlLink ?? null,
      customer_email: e.attendees?.[0]?.email ?? null,
      customer_name: e.attendees?.[0]?.displayName ?? null,
    }));
  } else {
    const params = new URLSearchParams({
      startDateTime: nowIso, endDateTime: horizon, $top: "100", $orderby: "start/dateTime",
    });
    const r = await fetch(`https://graph.microsoft.com/v1.0/me/calendarView?${params}`, {
      headers: { Authorization: `Bearer ${token}`, Prefer: 'outlook.timezone="UTC"' },
    });
    if (!r.ok) throw new Error(`outlook_list_${r.status}`);
    const j = await r.json();
    events = (j.value ?? []).map((e: any) => ({
      external_event_id: e.id,
      title: e.subject ?? "Untitled event",
      notes: e.bodyPreview ?? null,
      scheduled_at: e.start?.dateTime ? `${e.start.dateTime}Z` : null,
      end: e.end?.dateTime ? `${e.end.dateTime}Z` : null,
      external_url: e.webLink ?? null,
      customer_email: e.attendees?.[0]?.emailAddress?.address ?? null,
      customer_name: e.attendees?.[0]?.emailAddress?.name ?? null,
    }));
  }

  let pulled = 0;
  for (const ev of events) {
    if (!ev.scheduled_at) continue;
    const duration = ev.end ? Math.max(5, Math.round((new Date(ev.end).getTime() - new Date(ev.scheduled_at).getTime()) / 60_000)) : 30;
    const { data: existing } = await supabaseAdmin.from("appointments")
      .select("id").eq("owner_id", ownerId).eq("external_event_id", ev.external_event_id).maybeSingle();
    const row = {
      owner_id: ownerId,
      title: ev.title, notes: ev.notes,
      scheduled_at: ev.scheduled_at,
      duration_minutes: duration,
      customer_email: ev.customer_email, customer_name: ev.customer_name,
      external_url: ev.external_url, external_event_id: ev.external_event_id,
      source: integ.provider, status: "confirmed",
    };
    if (existing) {
      await supabaseAdmin.from("appointments").update(row).eq("id", existing.id);
    } else {
      await supabaseAdmin.from("appointments").insert(row);
      pulled++;
      // If we can map the attendee to a contact by email, advance pipeline stage.
      if (ev.customer_email) {
        const { data: matched } = await supabaseAdmin.from("contacts")
          .select("id").eq("owner_id", ownerId).eq("email", ev.customer_email).maybeSingle();
        if (matched?.id) {
          try {
            const { onAppointmentBooked } = await import("@/lib/crm-automation.server");
            await onAppointmentBooked(matched.id);
          } catch {}
        }
      }
    }
  }
  return { pulled };
}

export { refreshGoogleToken, refreshOutlookToken };
