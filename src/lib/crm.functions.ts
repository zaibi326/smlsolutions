import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { STAGES } from "./stages";

export const listPipeline = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("contacts")
      .select("id, name, phone, email, lead_stage, lead_score, deal_value, qualification, tags, next_followup_at, last_contacted_at, updated_at")
      .eq("owner_id", context.userId)
      .order("updated_at", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    return { contacts: data ?? [] };
  });

export const updateContactStage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    id: z.string().uuid(),
    lead_stage: z.enum(STAGES),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: before } = await context.supabase.from("contacts")
      .select("lead_stage").eq("id", data.id).eq("owner_id", context.userId).maybeSingle();
    if (!before) throw new Error("Lead not found");
    const { error } = await context.supabase.from("contacts")
      .update({ lead_stage: data.lead_stage })
      .eq("id", data.id).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    const { onStageChanged } = await import("./accounting.server");
    await onStageChanged(context.userId, data.id, before.lead_stage ?? null, data.lead_stage);
    return { ok: true };
  });

export const updateContactCrm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    id: z.string().uuid(),
    lead_stage: z.enum(STAGES).optional(),
    deal_value: z.number().min(0).max(10_000_000).optional(),
    next_followup_at: z.string().nullable().optional(),
    lead_score: z.number().int().min(0).max(100).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { id, ...patch } = data;
    const { data: before } = await context.supabase.from("contacts")
      .select("lead_stage").eq("id", id).eq("owner_id", context.userId).maybeSingle();
    if (!before) throw new Error("Lead not found");
    const { error } = await context.supabase.from("contacts")
      .update(patch).eq("id", id).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    if (patch.lead_stage) {
      const { onStageChanged } = await import("./accounting.server");
      await onStageChanged(context.userId, id, before.lead_stage ?? null, patch.lead_stage);
    }
    return { ok: true };
  });

// Reminders
export const listReminders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("lead_reminders")
      .select("*")
      .eq("owner_id", context.userId)
      .order("due_at", { ascending: true })
      .limit(200);
    if (error) throw new Error(error.message);
    const reminders = data ?? [];
    const contactIds = Array.from(new Set(reminders.map((r: any) => r.contact_id).filter(Boolean)));
    let contactsMap: Record<string, { name: string | null; phone: string | null }> = {};
    if (contactIds.length) {
      const { data: cs } = await context.supabase
        .from("contacts")
        .select("id, name, phone")
        .in("id", contactIds);
      for (const c of cs ?? []) contactsMap[c.id] = { name: c.name, phone: c.phone };
    }
    return {
      reminders: reminders.map((r: any) => ({ ...r, contacts: contactsMap[r.contact_id] ?? null })),
    };
  });

export const createReminder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    contact_id: z.string().uuid(),
    title: z.string().min(1).max(200),
    note: z.string().max(2000).optional().nullable(),
    due_at: z.string(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("lead_reminders").insert({
      ...data, owner_id: context.userId,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const completeReminder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("lead_reminders")
      .update({ status: "done", completed_at: new Date().toISOString() })
      .eq("id", data.id).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteReminder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("lead_reminders")
      .delete().eq("id", data.id).eq("owner_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// CRM analytics: funnel + response rate + conversion
export const getCrmAnalytics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const since = new Date(Date.now() - 30 * 86400000).toISOString();

    const [contactsRes, msgsRes, apptsRes, remindersRes] = await Promise.all([
      supabase.from("contacts").select("lead_stage, deal_value, qualification, created_at").eq("owner_id", userId),
      supabase.from("messages").select("sender, conversation_id, created_at").eq("owner_id", userId).gte("created_at", since),
      supabase.from("appointments").select("status").eq("owner_id", userId).gte("created_at", since),
      supabase.from("lead_reminders").select("status, due_at").eq("owner_id", userId),
    ]);

    const contacts = contactsRes.data ?? [];
    const funnel: Record<string, number> = { new: 0, contacted: 0, qualified: 0, appointment_scheduled: 0, proposal_sent: 0, invoice_sent: 0, deposit_paid: 0, project_active: 0, won: 0, lost: 0 };
    let pipelineValue = 0; let wonValue = 0;
    for (const c of contacts) {
      const s = (c.lead_stage as string) || "new";
      if (funnel[s] !== undefined) funnel[s]++;
      const v = Number(c.deal_value) || 0;
      if (s === "won") wonValue += v;
      else if (s !== "lost") pipelineValue += v;
    }

    const msgs = msgsRes.data ?? [];
    const convoFirstInbound = new Map<string, string>();
    const convoFirstAi = new Map<string, string>();
    for (const m of msgs) {
      const cid = m.conversation_id as string;
      if (m.sender === "contact" && !convoFirstInbound.has(cid)) convoFirstInbound.set(cid, m.created_at as string);
      if ((m.sender === "ai" || m.sender === "user") && !convoFirstAi.has(cid)) convoFirstAi.set(cid, m.created_at as string);
    }
    let responded = 0; let totalResp = 0; let sumDelay = 0;
    for (const [cid, inAt] of convoFirstInbound) {
      totalResp++;
      const out = convoFirstAi.get(cid);
      if (out && new Date(out).getTime() >= new Date(inAt).getTime()) {
        responded++;
        sumDelay += (new Date(out).getTime() - new Date(inAt).getTime()) / 1000;
      }
    }
    const responseRate = totalResp ? Math.round((responded / totalResp) * 100) : 0;
    const avgResponseSec = responded ? Math.round(sumDelay / responded) : 0;

    const appts = apptsRes.data ?? [];
    const meetingsBooked = appts.filter((a) => ["confirmed", "completed", "requested"].includes(a.status as string)).length;

    const reminders = remindersRes.data ?? [];
    const overdue = reminders.filter((r) => r.status === "pending" && new Date(r.due_at as string) < new Date()).length;
    const upcoming = reminders.filter((r) => r.status === "pending" && new Date(r.due_at as string) >= new Date()).length;

    const totalLeads = contacts.length;
    const conversionRate = totalLeads ? Math.round((funnel.won / totalLeads) * 100) : 0;

    return {
      funnel,
      pipelineValue,
      wonValue,
      responseRate,
      avgResponseSec,
      meetingsBooked,
      overdue,
      upcoming,
      totalLeads,
      conversionRate,
    };
  });
