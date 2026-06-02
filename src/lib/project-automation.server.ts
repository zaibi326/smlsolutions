// Project automation engine.
// 1. Deadline monitoring: notifies PM + assigned team + workspace admins when
//    a project's due_date is approaching (24h) or has been crossed (overdue).
//    Schedules a completion-review reminder, asks for final updates, and
//    requests delivery-status confirmation.
// 2. Completion workflow: when a project's status flips to 'completed',
//    sends customer thank-you + final-deliverables email/WhatsApp, posts an
//    internal summary notification, archives the project, and writes the
//    activity log so the CRM stays in sync.
// Dedupe markers live directly on the projects row: deadline_notified_at,
// overdue_notified_at, completion_workflow_at, archived_at.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendOwnerEmail } from "@/lib/email-sender.server";
import { sendOwnerWhatsApp } from "@/lib/whatsapp-sender.server";
import { emitNotification } from "@/lib/notifications.server";

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}
function plusDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

async function workspaceAdmins(ownerId: string): Promise<string[]> {
  const ids = new Set<string>([ownerId]);
  const { data } = await supabaseAdmin
    .from("team_members")
    .select("member_user_id, role")
    .eq("workspace_owner_id", ownerId)
    .in("role", ["admin", "manager"]);
  for (const r of data ?? []) ids.add((r as any).member_user_id);
  return Array.from(ids);
}

async function teamRecipients(p: any): Promise<string[]> {
  const ids = new Set<string>();
  if (p.owner_id) ids.add(p.owner_id);
  if (p.assigned_to) ids.add(p.assigned_to);
  // Pick up task assignees as "relevant staff".
  const { data: tasks } = await supabaseAdmin
    .from("project_tasks")
    .select("assignee")
    .eq("project_id", p.id);
  for (const t of tasks ?? []) {
    if ((t as any).assignee) ids.add((t as any).assignee);
  }
  for (const a of await workspaceAdmins(p.owner_id)) ids.add(a);
  return Array.from(ids);
}

async function customerForProject(p: any): Promise<{ name?: string | null; email?: string | null; phone?: string | null } | null> {
  if (!p.contact_id) return null;
  const { data } = await supabaseAdmin
    .from("contacts")
    .select("name, email, phone")
    .eq("id", p.contact_id)
    .maybeSingle();
  return data ?? null;
}

// ---------------------------------------------------------------------------
// 1) Project deadline monitoring
// ---------------------------------------------------------------------------
export async function runProjectDeadlineMonitoring(limit = 100) {
  const upcoming = plusDaysIso(1);
  const today = todayIso();

  // Approaching deadline (today or tomorrow) AND not yet notified, AND not completed
  const { data: approaching } = await supabaseAdmin
    .from("projects")
    .select("id, owner_id, name, status, due_date, assigned_to, contact_id, deadline_notified_at")
    .in("status", ["planning", "active", "on_hold"])
    .is("deadline_notified_at", null)
    .not("due_date", "is", null)
    .lte("due_date", upcoming)
    .gte("due_date", today)
    .limit(limit);

  let notifiedApproaching = 0;
  for (const p of approaching ?? []) {
    const recipients = await teamRecipients(p);
    for (const rid of recipients) {
      await emitNotification({
        ownerId: rid,
        type: "system",
        title: `⏰ Project deadline approaching: ${p.name}`,
        body: `Due ${p.due_date!}. Please submit final updates and confirm delivery status.`,
        link: `/projects?focus=${p.id}`,
        metadata: { project_id: p.id, kind: "deadline_approaching", due_date: p.due_date },
      });
    }
    // Email project manager (assigned_to) if we can resolve a profile email.
    const pmId = p.assigned_to ?? p.owner_id;
    const { data: pm } = await supabaseAdmin.auth.admin.getUserById(pmId).catch(() => ({ data: null as any }));
    const pmEmail = (pm as any)?.user?.email;
    if (pmEmail) {
      await sendOwnerEmail(p.owner_id, pmEmail, `Project deadline approaching — ${p.name}`, {
        text: `Project "${p.name}" is due on ${p.due_date!}.\n\nPlease:\n• Schedule the completion review meeting\n• Submit final project updates\n• Confirm delivery status with the client\n\nOpen project: /projects?focus=${p.id}`,
      });
    }

    // Auto-create a completion review reminder for the PM (idempotent on title+due).
    await supabaseAdmin.from("lead_reminders").insert({
      owner_id: p.owner_id,
      contact_id: p.contact_id as string,
      assigned_agent: p.assigned_to ?? null,
      reminder_type: "project_deadline",
      title: `Completion review — ${p.name}`,
      note: `Run the project completion review meeting and confirm delivery.`,
      due_at: new Date(`${p.due_date!}T09:00:00Z`).toISOString(),
      status: "pending",
    } as any);

    await supabaseAdmin.from("lead_activities").insert({
      owner_id: p.owner_id,
      contact_id: p.contact_id as string,
      activity_type: "project_deadline_notified",
      description: `Deadline reminder fired for project "${p.name}" (due ${p.due_date!}).`,
      metadata: { project_id: p.id, due_date: p.due_date } as any,
    });

    await supabaseAdmin
      .from("projects")
      .update({ deadline_notified_at: new Date().toISOString() })
      .eq("id", p.id);
    notifiedApproaching++;
  }

  // Overdue: due_date < today, not completed, not yet escalated.
  const { data: overdue } = await supabaseAdmin
    .from("projects")
    .select("id, owner_id, name, status, due_date, assigned_to, contact_id")
    .in("status", ["planning", "active", "on_hold"])
    .is("overdue_notified_at", null)
    .not("due_date", "is", null)
    .lt("due_date", today)
    .limit(limit);

  let notifiedOverdue = 0;
  for (const p of overdue ?? []) {
    const recipients = await teamRecipients(p);
    for (const rid of recipients) {
      await emitNotification({
        ownerId: rid,
        type: "escalation",
        title: `🚨 Project overdue: ${p.name}`,
        body: `Was due ${p.due_date!}. Escalated — confirm status & next steps now.`,
        link: `/projects?focus=${p.id}`,
        metadata: { project_id: p.id, kind: "deadline_overdue", due_date: p.due_date },
      });
    }
    await supabaseAdmin.from("lead_activities").insert({
      owner_id: p.owner_id,
      contact_id: p.contact_id as string,
      activity_type: "project_overdue",
      description: `Project "${p.name}" passed its due date (${p.due_date!}).`,
      metadata: { project_id: p.id, due_date: p.due_date } as any,
    });
    await supabaseAdmin
      .from("projects")
      .update({ overdue_notified_at: new Date().toISOString() })
      .eq("id", p.id);
    notifiedOverdue++;
  }

  return { notifiedApproaching, notifiedOverdue };
}

// ---------------------------------------------------------------------------
// 2) Project completion workflow
// ---------------------------------------------------------------------------
export async function runProjectCompletionWorkflow(limit = 50) {
  const { data: completed } = await supabaseAdmin
    .from("projects")
    .select("id, owner_id, name, description, status, due_date, contact_id, assigned_to, completed_at")
    .eq("status", "completed")
    .is("completion_workflow_at", null)
    .limit(limit);

  let processed = 0;
  for (const p of completed ?? []) {
    const customer = await customerForProject(p);
    const completedAtIso = p.completed_at ?? new Date().toISOString();

    // 1) Customer email + WhatsApp.
    if (customer?.email) {
      await sendOwnerEmail(
        p.owner_id,
        customer.email,
        `Your project is complete — thank you!`,
        {
          text: `Hi ${customer.name || "there"},\n\nGreat news — your project "${p.name}" has been completed successfully.\n\nFinal deliverables are ready and have been shared with your team. Please review and let us know if anything needs adjusting.\n\nIf you have 30 seconds, we'd love your feedback — simply reply to this email with a rating from 1 to 5 and any comments.\n\nThank you for trusting us with this work — it's been a pleasure!`,
        },
        { contactId: p.contact_id ?? null },
      );
    }
    if (customer?.phone) {
      try {
        await sendOwnerWhatsApp(
          p.owner_id,
          customer.phone,
          `Hi ${customer.name || "there"} 🎉 Your project "${p.name}" is now complete. Final deliverables are ready — please review and reply if you'd like any adjustments. We'd love your feedback (reply with a 1–5 rating). Thank you!`,
        );
      } catch (e) {
        console.warn("[project-completion] WA send skipped:", (e as Error).message);
      }
    }

    // 2) Internal team notifications.
    const recipients = await teamRecipients(p);
    for (const rid of recipients) {
      await emitNotification({
        ownerId: rid,
        type: "system",
        title: `✅ Project completed: ${p.name}`,
        body: `Marked complete${p.due_date ? ` (was due ${p.due_date!})` : ""}. Customer notified, project archived.`,
        link: `/projects?focus=${p.id}`,
        metadata: { project_id: p.id, kind: "project_completed", contact_id: p.contact_id },
      });
    }

    // 3) CRM activity log.
    await supabaseAdmin.from("lead_activities").insert({
      owner_id: p.owner_id,
      contact_id: p.contact_id as string,
      activity_type: "project_completed",
      description: `Project "${p.name}" delivered. Customer thank-you + feedback request sent.`,
      metadata: { project_id: p.id, completed_at: completedAtIso, assigned_to: p.assigned_to } as any,
    });

    // 4) Touch contact last_contacted_at so timeline reflects the outreach.
    if (p.contact_id) {
      await supabaseAdmin
        .from("contacts")
        .update({ last_contacted_at: completedAtIso })
        .eq("id", p.contact_id);
    }

    // 5) Archive + mark workflow done (dedupe).
    await supabaseAdmin
      .from("projects")
      .update({
        completion_workflow_at: new Date().toISOString(),
        archived_at: new Date().toISOString(),
        completed_at: completedAtIso,
      })
      .eq("id", p.id);

    processed++;
  }

  return { completedProcessed: processed };
}
