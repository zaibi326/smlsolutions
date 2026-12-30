import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function getSupabaseAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

async function workspaceOwner(userId: string): Promise<string> {
  const supabaseAdmin = await getSupabaseAdmin();
  const { data } = await supabaseAdmin
    .from("team_members")
    .select("workspace_owner_id")
    .eq("member_user_id", userId)
    .maybeSingle();
  return data?.workspace_owner_id ?? userId;
}

export const listProjects = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const owner = await workspaceOwner(context.userId);
    const supabaseAdmin = await getSupabaseAdmin();
    const { data, error } = await supabaseAdmin
      .from("projects")
      .select("*")
      .eq("owner_id", owner)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return { projects: data ?? [] };
  });

export const upsertProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) =>
    z.object({
      id: z.string().uuid().optional(),
      name: z.string().min(1).max(200),
      description: z.string().max(2000).optional().nullable(),
      status: z.enum(["planning", "active", "on_hold", "completed"]).default("planning"),
      priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
      due_date: z.string().optional().nullable(),
      contact_id: z.string().uuid().optional().nullable(),
      assigned_to: z.string().uuid().optional().nullable(),
      project_value_cents: z.number().int().min(0).optional(),
      currency: z.string().length(3).optional(),
    }).parse(i),
  )
  .handler(async ({ context, data }) => {
    const owner = await workspaceOwner(context.userId);
    const supabaseAdmin = await getSupabaseAdmin();
    const payload: any = { ...data, owner_id: owner };
    if (data.status === "completed") {
      payload.completed_at = new Date().toISOString();
    }
    const { error } = data.id
      ? await supabaseAdmin.from("projects").update(payload).eq("id", data.id).eq("owner_id", owner)
      : await supabaseAdmin.from("projects").insert(payload);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Re-open a completed project (resets archival + completion markers, increments counter).
export const reopenProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ id: z.string().uuid(), reason: z.string().max(500).optional() }).parse(i))
  .handler(async ({ context, data }) => {
    const owner = await workspaceOwner(context.userId);
    const supabaseAdmin = await getSupabaseAdmin();
    const { data: p } = await supabaseAdmin.from("projects")
      .select("id, owner_id, name, contact_id, reopen_count")
      .eq("id", data.id).eq("owner_id", owner).maybeSingle();
    if (!p) throw new Error("Project not found");
    await supabaseAdmin.from("projects").update({
      status: "active",
      archived_at: null,
      completion_workflow_at: null,
      completed_at: null,
      final_approval_status: "pending",
      final_approval_at: null,
      final_approval_by: null,
      reopened_at: new Date().toISOString(),
      reopen_count: (p as any).reopen_count + 1,
    } as any).eq("id", data.id);
    if (p.contact_id) {
      await supabaseAdmin.from("lead_activities").insert({
        owner_id: owner, contact_id: p.contact_id,
        activity_type: "project_reopened",
        description: `Project "${p.name}" was re-opened.${data.reason ? ` Reason: ${data.reason}` : ""}`,
        metadata: { project_id: p.id, reason: data.reason ?? null } as any,
      });
    }
    return { ok: true };
  });

// Final approval (manager sign-off before marking complete).
export const approveProjectCompletion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({
    id: z.string().uuid(),
    approve: z.boolean(),
    note: z.string().max(500).optional(),
  }).parse(i))
  .handler(async ({ context, data }) => {
    const owner = await workspaceOwner(context.userId);
    const supabaseAdmin = await getSupabaseAdmin();
    const update: any = {
      final_approval_status: data.approve ? "approved" : "rejected",
      final_approval_at: new Date().toISOString(),
      final_approval_by: context.userId,
    };
    if (data.approve) update.status = "completed";
    const { error } = await supabaseAdmin.from("projects").update(update).eq("id", data.id).eq("owner_id", owner);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Capture satisfaction rating (1-5) + optional comment. Triggers testimonial logic via cron.
export const submitProjectSatisfaction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({
    id: z.string().uuid(),
    rating: z.number().int().min(1).max(5),
    comment: z.string().max(2000).optional(),
  }).parse(i))
  .handler(async ({ context, data }) => {
    const owner = await workspaceOwner(context.userId);
    const supabaseAdmin = await getSupabaseAdmin();
    const { data: p } = await supabaseAdmin.from("projects")
      .select("id, name, contact_id").eq("id", data.id).eq("owner_id", owner).maybeSingle();
    if (!p) throw new Error("Project not found");
    await supabaseAdmin.from("projects").update({
      satisfaction_rating: data.rating,
      satisfaction_comment: data.comment ?? null,
      satisfaction_collected_at: new Date().toISOString(),
    } as any).eq("id", data.id);
    if (p.contact_id) {
      await supabaseAdmin.from("lead_activities").insert({
        owner_id: owner, contact_id: p.contact_id,
        activity_type: "project_satisfaction_recorded",
        description: `Satisfaction rating ${data.rating}/5 recorded for "${p.name}".`,
        metadata: { project_id: p.id, rating: data.rating, comment: data.comment ?? null } as any,
      });
    }
    return { ok: true };
  });

// Save a testimonial supplied by the customer (manually entered by team).
export const recordProjectTestimonial = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({
    id: z.string().uuid(),
    testimonial: z.string().min(1).max(4000),
  }).parse(i))
  .handler(async ({ context, data }) => {
    const owner = await workspaceOwner(context.userId);
    const supabaseAdmin = await getSupabaseAdmin();
    const { error } = await supabaseAdmin.from("projects").update({
      testimonial_text: data.testimonial,
      testimonial_collected_at: new Date().toISOString(),
    } as any).eq("id", data.id).eq("owner_id", owner);
    if (error) throw new Error(error.message);
    return { ok: true };
  });



export const deleteProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ id: z.string().uuid() }).parse(i))
  .handler(async ({ context, data }) => {
    const owner = await workspaceOwner(context.userId);
    const supabaseAdmin = await getSupabaseAdmin();
    const { error } = await supabaseAdmin.from("projects").delete().eq("id", data.id).eq("owner_id", owner);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const listProjectTasks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ project_id: z.string().uuid() }).parse(i))
  .handler(async ({ context, data }) => {
    const owner = await workspaceOwner(context.userId);
    const supabaseAdmin = await getSupabaseAdmin();
    const { data: rows, error } = await supabaseAdmin
      .from("project_tasks")
      .select("*")
      .eq("project_id", data.project_id)
      .eq("owner_id", owner)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return { tasks: rows ?? [] };
  });

export const upsertProjectTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) =>
    z.object({
      id: z.string().uuid().optional(),
      project_id: z.string().uuid(),
      title: z.string().min(1).max(300),
      status: z.enum(["todo", "in_progress", "done"]).default("todo"),
      assignee: z.string().uuid().optional().nullable(),
      due_date: z.string().optional().nullable(),
    }).parse(i),
  )
  .handler(async ({ context, data }) => {
    const owner = await workspaceOwner(context.userId);
    const supabaseAdmin = await getSupabaseAdmin();
    const payload = { ...data, owner_id: owner };
    const { error } = data.id
      ? await supabaseAdmin.from("project_tasks").update(payload).eq("id", data.id).eq("owner_id", owner)
      : await supabaseAdmin.from("project_tasks").insert(payload);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteProjectTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ id: z.string().uuid() }).parse(i))
  .handler(async ({ context, data }) => {
    const owner = await workspaceOwner(context.userId);
    const supabaseAdmin = await getSupabaseAdmin();
    const { error } = await supabaseAdmin.from("project_tasks").delete().eq("id", data.id).eq("owner_id", owner);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const getDashboardOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const owner = await workspaceOwner(context.userId);
    const supabaseAdmin = await getSupabaseAdmin();
    const [contactsRes, convosRes, projectsRes, tasksRes, notifRes, paidRes] = await Promise.all([
      supabaseAdmin.from("contacts").select("id, lead_stage, deal_value, assigned_agent, created_at").eq("owner_id", owner),
      supabaseAdmin.from("conversations").select("id, last_message_at, ai_priority, urgency").eq("owner_id", owner),
      supabaseAdmin.from("projects").select("status, priority, due_date, risk_level, risk_score, project_value_cents, satisfaction_rating, overdue_notified_at").eq("owner_id", owner),
      supabaseAdmin.from("project_tasks").select("status, due_date").eq("owner_id", owner),
      supabaseAdmin.from("notifications").select("id", { count: "exact", head: true }).eq("owner_id", owner).is("read_at", null),
      supabaseAdmin.from("invoices").select("contact_id, amount_cents").eq("owner_id", owner).eq("status", "paid"),
    ]);
    // A won deal is worth its deal value, or what its invoices actually brought
    // in when nobody filled the deal value in.
    const paidByContact = new Map<string, number>();
    for (const i of paidRes.data ?? []) {
      if (i.contact_id) paidByContact.set(i.contact_id, (paidByContact.get(i.contact_id) ?? 0) + (Number(i.amount_cents) || 0) / 100);
    }
    const contacts = (contactsRes.data ?? []).map((c) => ({ ...c, deal_value: Number(c.deal_value) || paidByContact.get(c.id) || 0 }));
    const projects = projectsRes.data ?? [];
    const tasks = tasksRes.data ?? [];
    const convos = convosRes.data ?? [];

    const wonContacts = contacts.filter((c: any) => c.lead_stage === "won");
    const revenueTotal = wonContacts.reduce((s: number, c: any) => s + (Number(c.deal_value) || 0), 0);

    // Monthly revenue (last 6 months)
    const now = new Date();
    const months: { month: string; revenue: number; deals: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = d.toISOString().slice(0, 7);
      months.push({ month: key, revenue: 0, deals: 0 });
    }
    for (const c of wonContacts) {
      const k = String(c.created_at).slice(0, 7);
      const slot = months.find((m) => m.month === k);
      if (slot) {
        slot.revenue += Number(c.deal_value) || 0;
        slot.deals += 1;
      }
    }

    // Agent leaderboard
    const agentMap: Record<string, { leads: number; won: number; value: number }> = {};
    for (const c of contacts as any[]) {
      const a = c.assigned_agent || "Unassigned";
      if (!agentMap[a]) agentMap[a] = { leads: 0, won: 0, value: 0 };
      agentMap[a].leads++;
      if (c.lead_stage === "won") {
        agentMap[a].won++;
        agentMap[a].value += Number(c.deal_value) || 0;
      }
    }
    const agentIds = Object.keys(agentMap).filter((k) => k !== "Unassigned");
    const { data: agentProfiles } = agentIds.length
      ? await supabaseAdmin.from("profiles").select("id, display_name").in("id", agentIds)
      : { data: [] };
    const agentNames = new Map((agentProfiles ?? []).map((p) => [p.id, p.display_name]));
    const leaderboard = Object.entries(agentMap)
      .map(([agent, v]) => ({ agent: agent === "Unassigned" ? agent : agentNames.get(agent) || "Team member", ...v, conversion: v.leads ? Math.round((v.won / v.leads) * 100) : 0 }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);

    const today = new Date().toISOString().slice(0, 10);
    const overdueTasks = tasks.filter((t: any) => t.status !== "done" && t.due_date && t.due_date < today).length;
    const activeProjects = projects.filter((p: any) => p.status === "active").length;
    const urgentConvos = convos.filter((c: any) => c.urgency === "high" || (c.ai_priority ?? 0) >= 80).length;
    const overdueProjects = projects.filter((p: any) => p.due_date && p.due_date < today && p.status !== "completed").length;
    const atRiskProjects = projects.filter((p: any) => p.risk_level === "high" || p.risk_level === "critical").length;
    const projectValueDelivered = projects
      .filter((p: any) => p.status === "completed")
      .reduce((s: number, p: any) => s + (Number(p.project_value_cents) || 0), 0) / 100;
    const ratedProjects = projects.filter((p: any) => p.satisfaction_rating);
    const avgSatisfaction = ratedProjects.length
      ? ratedProjects.reduce((s: number, p: any) => s + Number(p.satisfaction_rating), 0) / ratedProjects.length
      : null;

    return {
      stats: {
        contacts: contacts.length,
        conversations: convos.length,
        unreadNotifications: notifRes.count ?? 0,
        revenueTotal,
        wonDeals: wonContacts.length,
        activeProjects,
        overdueTasks,
        urgentConvos,
        overdueProjects,
        atRiskProjects,
        projectValueDelivered,
        avgSatisfaction,
      },
      months,
      leaderboard,
    };
  });
