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

async function agentNameMap(ids: string[]): Promise<Record<string, string>> {
  const supabaseAdmin = await getSupabaseAdmin();
  const out: Record<string, string> = {};
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return out;
  const { data: profiles } = await supabaseAdmin
    .from("profiles")
    .select("id, display_name")
    .in("id", unique);
  for (const p of profiles ?? []) out[p.id] = p.display_name ?? p.id.slice(0, 6);
  await Promise.all(
    unique
      .filter((id) => !out[id])
      .map(async (id) => {
        try {
          const { data } = await supabaseAdmin.auth.admin.getUserById(id);
          out[id] = data.user?.email ?? id.slice(0, 6);
        } catch {
          out[id] = id.slice(0, 6);
        }
      }),
  );
  return out;
}

export const getManagerControls = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const owner = await workspaceOwner(context.userId);
    const supabaseAdmin = await getSupabaseAdmin();
    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);
    const since48h = new Date(Date.now() - 48 * 3600_000).toISOString();

    const [convosRes, urgentLeadsRes, overdueRemRes, staleRes] = await Promise.all([
      supabaseAdmin
        .from("conversations")
        .select("id, contact_id, last_message_at, last_message_preview, unread_count, ai_priority, urgency, status, mode")
        .eq("owner_id", owner)
        .order("last_message_at", { ascending: false, nullsFirst: false })
        .limit(15),
      supabaseAdmin
        .from("contacts")
        .select("id, name, phone, assigned_agent, lead_stage, lead_score, lead_priority, next_followup_at, last_contacted_at")
        .eq("owner_id", owner)
        .or("lead_priority.eq.high,lead_score.gte.80")
        .neq("lead_stage", "won")
        .neq("lead_stage", "lost")
        .order("lead_score", { ascending: false })
        .limit(20),
      supabaseAdmin
        .from("lead_reminders")
        .select("id, title, due_at, status, contact_id, assigned_agent")
        .eq("owner_id", owner)
        .eq("status", "pending")
        .lt("due_at", now.toISOString())
        .order("due_at", { ascending: true })
        .limit(20),
      supabaseAdmin
        .from("contacts")
        .select("id, name, phone, assigned_agent, last_contacted_at, lead_stage")
        .eq("owner_id", owner)
        .neq("lead_stage", "won")
        .neq("lead_stage", "lost")
        .lt("last_contacted_at", since48h)
        .order("last_contacted_at", { ascending: true })
        .limit(20),
    ]);

    const convos = (convosRes.data ?? []) as any[];
    const contactIds = convos.map((c: any) => c.contact_id).filter(Boolean) as string[];
    const { data: contactRows } = contactIds.length
      ? await supabaseAdmin
          .from("contacts")
          .select("id, name, phone, assigned_agent, lead_stage, lead_score")
          .in("id", contactIds)
      : { data: [] };
    const contactMap = new Map((contactRows ?? []).map((c: any) => [c.id, c]));

    const agentIds = [
      ...convos.map((c) => (contactMap.get(c.contact_id) as any)?.assigned_agent),
      ...((urgentLeadsRes.data ?? []) as any[]).map((c: any) => c.assigned_agent),
      ...((overdueRemRes.data ?? []) as any[]).map((r: any) => r.assigned_agent),
      ...((staleRes.data ?? []) as any[]).map((c: any) => c.assigned_agent),
    ].filter(Boolean) as string[];
    const names = await agentNameMap(agentIds);

    const inbox = convos.map((c: any) => {
      const ct = contactMap.get(c.contact_id) as any;
      return {
        id: c.id,
        contact_id: c.contact_id,
        contact_name: ct?.name ?? "Unknown",
        contact_phone: ct?.phone ?? "",
        agent: ct?.assigned_agent ? names[ct.assigned_agent] : "Unassigned",
        last_message_at: c.last_message_at,
        preview: c.last_message_preview ?? "",
        unread: c.unread_count ?? 0,
        priority: c.ai_priority ?? 0,
        urgency: c.urgency ?? "",
        mode: c.mode,
      };
    });

    const urgentLeads = ((urgentLeadsRes.data ?? []) as any[]).map((c: any) => ({
      ...c,
      agent_name: c.assigned_agent ? names[c.assigned_agent] : "Unassigned",
    }));
    const overdueReminders = ((overdueRemRes.data ?? []) as any[]).map((r: any) => ({
      ...r,
      agent_name: r.assigned_agent ? names[r.assigned_agent] : "Unassigned",
    }));
    const staleLeads = ((staleRes.data ?? []) as any[]).map((c: any) => ({
      ...c,
      agent_name: c.assigned_agent ? names[c.assigned_agent] : "Unassigned",
    }));

    return { inbox, urgentLeads, overdueReminders, staleLeads, todayIso };
  });

export const completeReminder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ id: z.string().uuid() }).parse(i))
  .handler(async ({ context, data }) => {
    const owner = await workspaceOwner(context.userId);
    const supabaseAdmin = await getSupabaseAdmin();
    const { error } = await supabaseAdmin
      .from("lead_reminders")
      .update({ status: "done", completed_at: new Date().toISOString() })
      .eq("id", data.id)
      .eq("owner_id", owner);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const reassignContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) =>
    z.object({
      contact_id: z.string().uuid(),
      agent_id: z.string().uuid().nullable(),
    }).parse(i),
  )
  .handler(async ({ context, data }) => {
    const owner = await workspaceOwner(context.userId);
    const supabaseAdmin = await getSupabaseAdmin();
    const { error } = await supabaseAdmin
      .from("contacts")
      .update({ assigned_agent: data.agent_id })
      .eq("id", data.contact_id)
      .eq("owner_id", owner);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const listWorkspaceAgents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const owner = await workspaceOwner(context.userId);
    const supabaseAdmin = await getSupabaseAdmin();
    const { data: members } = await supabaseAdmin
      .from("team_members")
      .select("member_user_id, role")
      .eq("workspace_owner_id", owner);
    const ids = [owner, ...(((members ?? []) as any[]).map((m: any) => m.member_user_id))];
    const names = await agentNameMap(ids);
    return {
      agents: ids.map((id) => ({
        id,
        name: names[id] ?? id.slice(0, 6),
        is_owner: id === owner,
        role: id === owner ? "admin" : ((members ?? []) as any[]).find((m: any) => m.member_user_id === id)?.role ?? "member",
      })),
    };
  });

// "My Work" — per-user team dashboard: assigned tasks, upcoming deadlines,
// upcoming appointments. Scoped to the calling user across their workspace.
export const getMyWork = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const owner = await workspaceOwner(context.userId);
    const supabaseAdmin = await getSupabaseAdmin();
    const me = context.userId;
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const in7d = new Date(now.getTime() + 7 * 24 * 3600_000).toISOString();
    const in14dDate = new Date(now.getTime() + 14 * 24 * 3600_000).toISOString().slice(0, 10);

    const [tasksRes, projDueRes, apptRes, remRes] = await Promise.all([
      supabaseAdmin.from("project_tasks")
        .select("id, title, status, due_date, project_id, projects(name)")
        .eq("owner_id", owner)
        .eq("assignee", me)
        .neq("status", "done")
        .order("due_date", { ascending: true, nullsFirst: false })
        .limit(20),
      supabaseAdmin.from("projects")
        .select("id, name, status, due_date, priority")
        .eq("owner_id", owner)
        .eq("assigned_to", me)
        .neq("status", "completed")
        .not("due_date", "is", null)
        .lte("due_date", in14dDate)
        .order("due_date", { ascending: true })
        .limit(10),
      supabaseAdmin.from("appointments")
        .select("id, title, scheduled_at, status, customer_name, external_url, contact_id")
        .eq("owner_id", owner)
        .in("status", ["requested", "confirmed"])
        .gte("scheduled_at", now.toISOString())
        .lte("scheduled_at", in7d)
        .order("scheduled_at", { ascending: true })
        .limit(10),
      supabaseAdmin.from("lead_reminders")
        .select("id, title, due_at, status, contact_id")
        .eq("owner_id", owner)
        .eq("assigned_agent", me)
        .eq("status", "pending")
        .order("due_at", { ascending: true })
        .limit(15),
    ]);

    // Filter agent-owned appointments by assigned_agent on their contact.
    const apptList = (apptRes.data ?? []) as any[];
    const contactIds = Array.from(new Set(apptList.map((a) => a.contact_id).filter(Boolean)));
    let mineByContact = new Set<string>();
    if (contactIds.length > 0) {
      const { data: cs } = await supabaseAdmin.from("contacts")
        .select("id, assigned_agent").in("id", contactIds);
      mineByContact = new Set(((cs ?? []) as any[]).filter((c) => c.assigned_agent === me).map((c) => c.id));
    }
    const myAppts = apptList.filter((a) => !a.contact_id || mineByContact.has(a.contact_id));

    const tasks = ((tasksRes.data ?? []) as any[]).map((t) => ({
      id: t.id, title: t.title, status: t.status, due_date: t.due_date,
      project_id: t.project_id, project_name: t.projects?.name ?? "Project",
      overdue: t.due_date && t.due_date < today,
    }));

    return {
      tasks,
      projectDeadlines: (projDueRes.data ?? []) as any[],
      appointments: myAppts,
      reminders: (remRes.data ?? []) as any[],
      today,
    };
  });

// Team meeting schedule calendar — managers see all workspace appointments;
// agents see only appointments tied to contacts they own. Returns next `days`
// window (default 30) with join links + status.
export const getTeamSchedule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { days?: number } | undefined) => ({ days: d?.days ?? 30 }))
  .handler(async ({ data, context }) => {
    const owner = await workspaceOwner(context.userId);
    const supabaseAdmin = await getSupabaseAdmin();
    const me = context.userId;
    const isManager = owner === me;
    const now = new Date();
    const until = new Date(now.getTime() + data.days * 24 * 3600_000).toISOString();

    const { data: appts } = await supabaseAdmin
      .from("appointments")
      .select("id, title, scheduled_at, duration_min, status, customer_name, customer_email, external_url, contact_id, location, notes")
      .eq("owner_id", owner)
      .in("status", ["requested", "confirmed", "completed"])
      .gte("scheduled_at", now.toISOString())
      .lte("scheduled_at", until)
      .order("scheduled_at", { ascending: true });

    let list = (appts ?? []) as any[];

    // Pull contact -> assigned agent map for both filtering (agents) and labels (managers).
    const contactIds = Array.from(new Set(list.map((a) => a.contact_id).filter(Boolean)));
    let assignedByContact: Record<string, string | null> = {};
    if (contactIds.length > 0) {
      const { data: cs } = await supabaseAdmin
        .from("contacts")
        .select("id, assigned_agent")
        .in("id", contactIds);
      for (const c of (cs ?? []) as any[]) assignedByContact[c.id] = c.assigned_agent ?? null;
    }

    if (!isManager) {
      list = list.filter((a) => !a.contact_id || assignedByContact[a.contact_id] === me);
    }

    const agentIds = Array.from(new Set(Object.values(assignedByContact).filter(Boolean) as string[]));
    const names = await agentNameMap(agentIds);

    const items = list.map((a) => ({
      ...a,
      assigned_agent_id: a.contact_id ? assignedByContact[a.contact_id] ?? null : null,
      assigned_agent_name: a.contact_id && assignedByContact[a.contact_id]
        ? names[assignedByContact[a.contact_id] as string] ?? "Agent"
        : null,
    }));

    return { isManager, items, days: data.days };
  });
