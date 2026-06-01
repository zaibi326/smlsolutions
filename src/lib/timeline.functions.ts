import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type TimelineKind =
  | "message_in" | "message_out" | "activity" | "reminder"
  | "appointment" | "project" | "workflow_run";

export interface TimelineItem {
  id: string;
  kind: TimelineKind;
  at: string;
  title: string;
  body?: string | null;
  meta?: Record<string, any>;
}

export const getContactTimeline = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    contactId: z.string().uuid(),
    limit: z.number().int().min(10).max(500).default(150),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const cid = data.contactId;

    const [contactRes, convosRes, activitiesRes, remindersRes, apptsRes, projectsRes] = await Promise.all([
      supabase.from("contacts").select("*").eq("id", cid).maybeSingle(),
      supabase.from("conversations").select("id").eq("contact_id", cid),
      supabase.from("lead_activities").select("*").eq("contact_id", cid).order("created_at", { ascending: false }).limit(data.limit),
      supabase.from("lead_reminders").select("*").eq("contact_id", cid).order("due_at", { ascending: false }).limit(50),
      supabase.from("appointments").select("*").eq("contact_id", cid).order("scheduled_at", { ascending: false }).limit(50),
      supabase.from("projects").select("*").eq("contact_id", cid).order("created_at", { ascending: false }).limit(20),
    ]);

    if (contactRes.error) throw new Error(contactRes.error.message);
    if (!contactRes.data) throw new Error("Contact not found");

    const convIds = (convosRes.data ?? []).map((c: any) => c.id);
    let messages: any[] = [];
    let workflowRuns: any[] = [];
    if (convIds.length) {
      const { data: msgs } = await supabase.from("messages")
        .select("id, conversation_id, direction, sender, content, type, created_at, status")
        .in("conversation_id", convIds)
        .order("created_at", { ascending: false })
        .limit(data.limit);
      messages = msgs ?? [];
    }
    const { data: runs } = await supabase.from("workflow_runs")
      .select("id, workflow_id, status, actions_run, ran_at, error")
      .eq("contact_id", cid).order("ran_at", { ascending: false }).limit(20);
    workflowRuns = runs ?? [];

    const items: TimelineItem[] = [];

    for (const m of messages) {
      items.push({
        id: `msg-${m.id}`,
        kind: m.direction === "inbound" ? "message_in" : "message_out",
        at: m.created_at,
        title: m.direction === "inbound" ? "Inbound message" : (m.sender === "ai" ? "AI reply" : "Outbound message"),
        body: (m.content ?? "").slice(0, 280),
        meta: { type: m.type, status: m.status },
      });
    }
    for (const a of activitiesRes.data ?? []) {
      items.push({ id: `act-${a.id}`, kind: "activity", at: a.created_at, title: a.activity_type, body: a.description, meta: (a.metadata as any) ?? undefined });
    }
    for (const r of remindersRes.data ?? []) {
      items.push({
        id: `rem-${r.id}`, kind: "reminder", at: r.due_at,
        title: `Reminder: ${r.title}`, body: r.note,
        meta: { status: r.status, type: r.reminder_type },
      });
    }
    for (const a of apptsRes.data ?? []) {
      items.push({
        id: `apt-${a.id}`, kind: "appointment", at: a.scheduled_at ?? a.created_at,
        title: a.title || "Appointment", body: a.notes,
        meta: { status: a.status, outcome: a.outcome, duration: a.duration_minutes },
      });
    }
    for (const p of projectsRes.data ?? []) {
      items.push({
        id: `prj-${p.id}`, kind: "project", at: p.created_at,
        title: `Project: ${p.name}`, body: p.description,
        meta: { status: p.status, priority: p.priority, due_date: p.due_date },
      });
    }
    for (const r of workflowRuns) {
      items.push({
        id: `wf-${r.id}`, kind: "workflow_run", at: r.ran_at,
        title: `Workflow ${r.status}`, body: r.error || `${r.actions_run} action(s)`,
        meta: { workflow_id: r.workflow_id },
      });
    }

    items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

    return {
      contact: contactRes.data,
      items: items.slice(0, data.limit),
      stats: {
        messages: messages.length,
        activities: (activitiesRes.data ?? []).length,
        reminders: (remindersRes.data ?? []).length,
        appointments: (apptsRes.data ?? []).length,
        projects: (projectsRes.data ?? []).length,
      },
    };
  });
