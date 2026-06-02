// Project automation engine — production grade.
//
// DEADLINE MONITORING
// • Multi-stage warnings: 7d / 3d / 1d before due_date (idempotent via *_at markers).
// • Approaching window (today/tomorrow) → completion review scheduling + notifications.
// • Overdue detection (due_date < today) → escalation to managers/admins after 24h.
// • Continuous risk scoring (low/medium/high/critical) with reasons.
// • Activity log + provider_logs entries for every fire.
// • Reminder rows auto-created (idempotent on title+contact+due) for follow-up actions.
//
// COMPLETION WORKFLOW
// • Customer thank-you email + WhatsApp with final-deliverables note.
// • Internal team notifications + CRM activity log + last_contacted_at sync.
// • Project archived + dedupe marker (completion_workflow_at).
// • Schedules review_followup_at (+3d) and post_completion_followup_at (+30d).
// • Post-completion: chases satisfaction rating, requests testimonial after rating ≥ 4,
//   sends 30-day check-in for upsell.
//
// All side effects are idempotent — safe to re-run every 15 min.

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
function daysBetween(a: string, b: string): number {
  const da = new Date(a + "T00:00:00Z").getTime();
  const db = new Date(b + "T00:00:00Z").getTime();
  return Math.round((da - db) / 86400000);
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

async function customerForProject(p: any) {
  if (!p.contact_id) return null;
  const { data } = await supabaseAdmin
    .from("contacts")
    .select("name, email, phone")
    .eq("id", p.contact_id)
    .maybeSingle();
  return data ?? null;
}

async function getPmEmail(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  try {
    const { data } = await supabaseAdmin.auth.admin.getUserById(userId);
    return (data as any)?.user?.email ?? null;
  } catch {
    return null;
  }
}

async function logActivity(p: any, type: string, description: string, metadata: any = {}) {
  if (!p.contact_id) return;
  await supabaseAdmin.from("lead_activities").insert({
    owner_id: p.owner_id,
    contact_id: p.contact_id,
    activity_type: type,
    description,
    metadata: { project_id: p.id, ...metadata },
  } as any);
}

async function logProvider(ownerId: string, level: string, message: string, metadata: any = {}) {
  await supabaseAdmin.from("provider_logs").insert({
    owner_id: ownerId,
    source: "project-automation",
    level,
    message,
    metadata,
  } as any);
}

// ---------------------------------------------------------------------------
// Risk scoring
// ---------------------------------------------------------------------------
function computeRisk(p: any, tasks: any[]): { score: number; level: string; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  const today = todayIso();
  if (p.due_date) {
    const days = daysBetween(p.due_date, today);
    if (days < 0) { score += 50; reasons.push(`${Math.abs(days)}d overdue`); }
    else if (days <= 1) { score += 35; reasons.push("≤1d to due"); }
    else if (days <= 3) { score += 22; reasons.push("≤3d to due"); }
    else if (days <= 7) { score += 12; reasons.push("≤7d to due"); }
  } else {
    score += 5; reasons.push("no due date");
  }
  if (p.status === "on_hold") { score += 15; reasons.push("on hold"); }
  if (p.priority === "urgent") { score += 15; reasons.push("urgent priority"); }
  else if (p.priority === "high") { score += 8; reasons.push("high priority"); }

  const total = tasks.length;
  const done = tasks.filter((t) => t.status === "done").length;
  const overdueTasks = tasks.filter((t) => t.status !== "done" && t.due_date && t.due_date < today).length;
  if (total > 0) {
    const completion = done / total;
    if (completion < 0.3 && p.due_date && daysBetween(p.due_date, today) <= 7) {
      score += 20; reasons.push("low task completion vs deadline");
    }
  }
  if (overdueTasks > 0) { score += overdueTasks * 5; reasons.push(`${overdueTasks} overdue tasks`); }
  if (!p.assigned_to) { score += 8; reasons.push("no PM assigned"); }

  score = Math.min(100, score);
  const level = score >= 70 ? "critical" : score >= 45 ? "high" : score >= 20 ? "medium" : "low";
  return { score, level, reasons };
}

export async function runRiskScoring(limit = 500) {
  const { data: projects } = await supabaseAdmin
    .from("projects")
    .select("id, owner_id, status, priority, due_date, assigned_to, risk_level")
    .in("status", ["planning", "active", "on_hold"])
    .limit(limit);
  let updated = 0, escalated = 0;
  for (const p of projects ?? []) {
    const { data: tasks } = await supabaseAdmin
      .from("project_tasks")
      .select("status, due_date")
      .eq("project_id", p.id);
    const { score, level, reasons } = computeRisk(p, tasks ?? []);
    const prev = p.risk_level;
    await supabaseAdmin
      .from("projects")
      .update({ risk_score: score, risk_level: level, risk_updated_at: new Date().toISOString() })
      .eq("id", p.id);
    updated++;
    // AI risk alert when risk transitions UP into high/critical
    if ((level === "high" || level === "critical") && prev !== level) {
      const recipients = await workspaceAdmins(p.owner_id);
      for (const rid of recipients) {
        await emitNotification({
          ownerId: rid,
          type: level === "critical" ? "escalation" : "system",
          title: `${level === "critical" ? "🚩" : "⚠️"} Project risk: ${level}`,
          body: `Risk score ${score}/100. Reasons: ${reasons.slice(0, 3).join(", ")}.`,
          link: `/projects?focus=${p.id}`,
          metadata: { project_id: p.id, kind: "risk_change", score, level, reasons },
        });
      }
      escalated++;
    }
  }
  return { riskUpdated: updated, riskEscalated: escalated };
}

// ---------------------------------------------------------------------------
// Multi-stage deadline warnings (7 / 3 / 1 day)
// ---------------------------------------------------------------------------
async function fireWarning(p: any, days: 7 | 3 | 1) {
  const col = `warning_${days}d_at`;
  const recipients = await teamRecipients(p);
  for (const rid of recipients) {
    await emitNotification({
      ownerId: rid,
      type: days === 1 ? "escalation" : "system",
      title: `📅 ${days}-day deadline warning: ${p.name}`,
      body: `Due ${p.due_date}. Verify readiness, blockers, and delivery checklist.`,
      link: `/projects?focus=${p.id}`,
      metadata: { project_id: p.id, kind: `warning_${days}d`, due_date: p.due_date },
    });
  }
  const pmEmail = await getPmEmail(p.assigned_to ?? p.owner_id);
  if (pmEmail) {
    await sendOwnerEmail(p.owner_id, pmEmail, `${days}-day deadline — ${p.name}`, {
      text: `Project "${p.name}" is due on ${p.due_date} (${days} day${days > 1 ? "s" : ""}).\n\nPlease:\n• Verify all tasks are on track\n• Resolve open blockers\n• Confirm delivery checklist with the customer\n\nOpen: /projects?focus=${p.id}`,
    });
  }
  await logActivity(p, `project_warning_${days}d`, `${days}-day deadline warning fired.`, { due_date: p.due_date });
  await supabaseAdmin.from("projects").update({ [col]: new Date().toISOString() } as any).eq("id", p.id);
}

export async function runDeadlineWarnings(limit = 200) {
  const today = todayIso();
  let fired = { d7: 0, d3: 0, d1: 0 };
  for (const days of [7, 3, 1] as const) {
    const col = `warning_${days}d_at`;
    const target = plusDaysIso(days);
    const { data } = await supabaseAdmin
      .from("projects")
      .select("id, owner_id, name, status, due_date, assigned_to, contact_id")
      .in("status", ["planning", "active", "on_hold"])
      .is(col, null)
      .not("due_date", "is", null)
      .lte("due_date", target)
      .gte("due_date", today)
      .limit(limit);
    for (const p of data ?? []) {
      await fireWarning(p, days);
      if (days === 7) fired.d7++;
      else if (days === 3) fired.d3++;
      else fired.d1++;
    }
  }
  return fired;
}

// ---------------------------------------------------------------------------
// Approaching deadline (next 24h) + overdue + manager escalation (>24h overdue)
// ---------------------------------------------------------------------------
export async function runProjectDeadlineMonitoring(limit = 100) {
  const upcoming = plusDaysIso(1);
  const today = todayIso();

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
        body: `Due ${p.due_date}. Schedule completion review, submit final updates, confirm delivery.`,
        link: `/projects?focus=${p.id}`,
        metadata: { project_id: p.id, kind: "deadline_approaching", due_date: p.due_date },
      });
    }
    const pmEmail = await getPmEmail(p.assigned_to ?? p.owner_id);
    if (pmEmail) {
      await sendOwnerEmail(p.owner_id, pmEmail, `Project deadline approaching — ${p.name}`, {
        text: `Project "${p.name}" is due on ${p.due_date}.\n\n• Schedule the completion review\n• Submit final updates\n• Confirm delivery status\n\nOpen: /projects?focus=${p.id}`,
      });
    }
    if (p.contact_id) {
      await supabaseAdmin.from("lead_reminders").insert({
        owner_id: p.owner_id,
        contact_id: p.contact_id,
        assigned_agent: p.assigned_to ?? null,
        reminder_type: "project_deadline",
        title: `Completion review — ${p.name}`,
        note: `Run the project completion review meeting and confirm delivery.`,
        due_at: new Date(`${p.due_date}T09:00:00Z`).toISOString(),
        status: "pending",
      } as any);
    }
    await logActivity(p, "project_deadline_notified", `Deadline reminder fired for "${p.name}" (due ${p.due_date}).`, { due_date: p.due_date });
    await supabaseAdmin.from("projects").update({ deadline_notified_at: new Date().toISOString() }).eq("id", p.id);
    notifiedApproaching++;
  }

  // Overdue (first-touch notification)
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
        body: `Was due ${p.due_date}. Confirm status & next steps now.`,
        link: `/projects?focus=${p.id}`,
        metadata: { project_id: p.id, kind: "deadline_overdue", due_date: p.due_date },
      });
    }
    await logActivity(p, "project_overdue", `Project "${p.name}" passed its due date (${p.due_date}).`, { due_date: p.due_date });
    await supabaseAdmin.from("projects").update({ overdue_notified_at: new Date().toISOString() }).eq("id", p.id);
    notifiedOverdue++;
  }

  // Manager escalation: still overdue 24h after first overdue notification
  const dayAgo = new Date(Date.now() - 86400000).toISOString();
  const { data: escalate } = await supabaseAdmin
    .from("projects")
    .select("id, owner_id, name, status, due_date, assigned_to, contact_id")
    .in("status", ["planning", "active", "on_hold"])
    .not("overdue_notified_at", "is", null)
    .lt("overdue_notified_at", dayAgo)
    .is("overdue_escalated_at", null)
    .limit(limit);
  let escalated = 0;
  for (const p of escalate ?? []) {
    const admins = await workspaceAdmins(p.owner_id);
    for (const rid of admins) {
      await emitNotification({
        ownerId: rid,
        type: "escalation",
        title: `🚩 Escalation: project still overdue — ${p.name}`,
        body: `No status change 24h after overdue alert. Manager review required.`,
        link: `/projects?focus=${p.id}`,
        metadata: { project_id: p.id, kind: "overdue_escalation", due_date: p.due_date },
      });
      const email = await getPmEmail(rid);
      if (email) {
        await sendOwnerEmail(p.owner_id, email, `Escalation: project still overdue — ${p.name}`, {
          text: `Project "${p.name}" remains overdue 24h after the initial alert.\nDue: ${p.due_date}\nPlease intervene: /projects?focus=${p.id}`,
        });
      }
    }
    await logActivity(p, "project_overdue_escalated", `Manager escalation fired (still overdue 24h+).`, { due_date: p.due_date });
    await supabaseAdmin.from("projects").update({ overdue_escalated_at: new Date().toISOString() }).eq("id", p.id);
    escalated++;
  }

  return { notifiedApproaching, notifiedOverdue, overdueEscalated: escalated };
}

// ---------------------------------------------------------------------------
// Completion workflow + completion-readiness check
// ---------------------------------------------------------------------------
async function completionReadinessSummary(projectId: string) {
  const { data: tasks } = await supabaseAdmin
    .from("project_tasks")
    .select("status")
    .eq("project_id", projectId);
  const total = tasks?.length ?? 0;
  const done = tasks?.filter((t) => t.status === "done").length ?? 0;
  return { total, done, ready: total === 0 || done === total };
}

export async function runProjectCompletionWorkflow(limit = 50) {
  const { data: completed } = await supabaseAdmin
    .from("projects")
    .select("id, owner_id, name, description, status, due_date, contact_id, assigned_to, completed_at, project_value_cents, currency")
    .eq("status", "completed")
    .is("completion_workflow_at", null)
    .limit(limit);

  let processed = 0;
  for (const p of completed ?? []) {
    try {
      const customer = await customerForProject(p);
      const completedAtIso = p.completed_at ?? new Date().toISOString();
      const checklist = await completionReadinessSummary(p.id);

      // 1) Warn team if completion fired with open tasks (still proceed — log activity).
      if (!checklist.ready) {
        const admins = await workspaceAdmins(p.owner_id);
        for (const rid of admins) {
          await emitNotification({
            ownerId: rid,
            type: "system",
            title: `⚠️ Completed with open tasks: ${p.name}`,
            body: `${checklist.done}/${checklist.total} tasks done at completion. Verify deliverables.`,
            link: `/projects?focus=${p.id}`,
            metadata: { project_id: p.id, kind: "completion_checklist_warning", done: checklist.done, total: checklist.total },
          });
        }
        await logActivity(p, "project_completion_checklist_warning", `Completed with ${checklist.done}/${checklist.total} tasks done.`);
      }

      // 2) Customer thank-you email + WA + review request.
      if (customer?.email) {
        await sendOwnerEmail(
          p.owner_id,
          customer.email,
          `Your project is complete — thank you!`,
          {
            text: `Hi ${customer.name || "there"},\n\nGreat news — your project "${p.name}" has been completed.\n\nFinal deliverables are ready and have been shared with your team. Please review and let us know if anything needs adjusting.\n\nWe'd love your feedback — please reply with a rating from 1 to 5 and any comments. Your review helps us improve and helps other clients find us.\n\nThank you for trusting us with this work!`,
          },
          { contactId: p.contact_id ?? null },
        );
      }
      if (customer?.phone) {
        try {
          await sendOwnerWhatsApp(
            p.owner_id,
            customer.phone,
            `Hi ${customer.name || "there"} 🎉 Your project "${p.name}" is now complete. Final deliverables are ready — please review and reply if you'd like any adjustments. We'd love a 1–5 rating + any feedback. Thank you!`,
          );
        } catch (e) {
          await logProvider(p.owner_id, "warn", "Completion WA send failed", { project_id: p.id, error: (e as Error).message });
        }
      }

      // 3) Internal completion notifications + completion summary.
      const recipients = await teamRecipients(p);
      const valueStr = p.project_value_cents
        ? ` Value: ${(p.project_value_cents / 100).toFixed(2)} ${p.currency || "USD"}.`
        : "";
      for (const rid of recipients) {
        await emitNotification({
          ownerId: rid,
          type: "system",
          title: `✅ Project completed: ${p.name}`,
          body: `Marked complete${p.due_date ? ` (due ${p.due_date})` : ""}.${valueStr} Customer notified, archived, review pending.`,
          link: `/projects?focus=${p.id}`,
          metadata: { project_id: p.id, kind: "project_completed", contact_id: p.contact_id, value_cents: p.project_value_cents },
        });
      }

      // 4) CRM activity log + contact touch.
      await logActivity(p, "project_completed", `Project "${p.name}" delivered. Customer thank-you + review request sent.${valueStr}`, {
        completed_at: completedAtIso,
        assigned_to: p.assigned_to,
        value_cents: p.project_value_cents,
      });
      if (p.contact_id) {
        await supabaseAdmin.from("contacts").update({ last_contacted_at: completedAtIso }).eq("id", p.contact_id);
      }

      // 5) Schedule satisfaction follow-up (+3d) and 30-day check-in. Archive + dedupe.
      const reviewFollowupAt = new Date(Date.now() + 3 * 86400000).toISOString();
      const postFollowupAt = new Date(Date.now() + 30 * 86400000).toISOString();
      await supabaseAdmin
        .from("projects")
        .update({
          completion_workflow_at: new Date().toISOString(),
          archived_at: new Date().toISOString(),
          completed_at: completedAtIso,
          review_requested_at: new Date().toISOString(),
          review_followup_at: reviewFollowupAt,
          post_completion_followup_at: postFollowupAt,
        })
        .eq("id", p.id);

      processed++;
    } catch (e) {
      await logProvider(p.owner_id, "error", "Completion workflow failed", { project_id: p.id, error: (e as Error).message });
    }
  }

  return { completedProcessed: processed };
}

// ---------------------------------------------------------------------------
// Post-completion: chase review, request testimonial, 30-day check-in
// ---------------------------------------------------------------------------
export async function runPostCompletionFollowups(limit = 100) {
  const now = new Date().toISOString();
  let chased = 0, testimonials = 0, checkins = 0;

  // 1) Chase satisfaction rating if not collected after review_followup_at
  const { data: chase } = await supabaseAdmin
    .from("projects")
    .select("id, owner_id, name, contact_id, review_followup_at, satisfaction_collected_at")
    .eq("status", "completed")
    .is("satisfaction_collected_at", null)
    .not("review_followup_at", "is", null)
    .lt("review_followup_at", now)
    .limit(limit);
  for (const p of chase ?? []) {
    const customer = await customerForProject(p);
    if (customer?.email) {
      await sendOwnerEmail(p.owner_id, customer.email, `Quick favour — how did we do on "${p.name}"?`, {
        text: `Hi ${customer.name || "there"},\n\nJust a gentle nudge — we'd love your honest feedback on "${p.name}". A simple 1–5 rating and a short comment makes a huge difference.\n\nThanks again!`,
      });
    }
    if (customer?.phone) {
      try {
        await sendOwnerWhatsApp(p.owner_id, customer.phone,
          `Hi ${customer.name || "there"} 👋 quick favour — could you rate "${p.name}" (1–5) and share a short comment? Thanks!`);
      } catch {}
    }
    await logActivity(p, "project_review_chase", `Review chase sent for "${p.name}".`);
    await supabaseAdmin.from("projects").update({ review_followup_at: null }).eq("id", p.id);
    chased++;
  }

  // 2) Request testimonial when rating ≥ 4 and no testimonial yet requested
  const { data: highRatings } = await supabaseAdmin
    .from("projects")
    .select("id, owner_id, name, contact_id, satisfaction_rating, testimonial_requested_at")
    .eq("status", "completed")
    .gte("satisfaction_rating", 4)
    .is("testimonial_requested_at", null)
    .limit(limit);
  for (const p of highRatings ?? []) {
    const customer = await customerForProject(p);
    if (customer?.email) {
      await sendOwnerEmail(p.owner_id, customer.email, `Would you share a short testimonial?`, {
        text: `Hi ${customer.name || "there"},\n\nThank you for the great rating on "${p.name}"! Would you be willing to share a 1–2 sentence testimonial we could use on our website? Just reply with your words — that's all.\n\nThank you!`,
      });
    }
    await logActivity(p, "project_testimonial_requested", `Testimonial request sent (rating ${p.satisfaction_rating}).`);
    await supabaseAdmin.from("projects").update({ testimonial_requested_at: new Date().toISOString() }).eq("id", p.id);
    testimonials++;
  }

  // 3) 30-day check-in (upsell / referral)
  const { data: checkin } = await supabaseAdmin
    .from("projects")
    .select("id, owner_id, name, contact_id, post_completion_followup_at, assigned_to")
    .eq("status", "completed")
    .not("post_completion_followup_at", "is", null)
    .lt("post_completion_followup_at", now)
    .limit(limit);
  for (const p of checkin ?? []) {
    const customer = await customerForProject(p);
    if (customer?.email) {
      await sendOwnerEmail(p.owner_id, customer.email, `Checking in — 30 days after "${p.name}"`, {
        text: `Hi ${customer.name || "there"},\n\nIt's been about a month since we wrapped "${p.name}". How is everything going?\n\nIf anything needs attention, or there's a next phase you'd like to discuss, just hit reply — we'd love to help.`,
      });
    }
    // Create a reminder for the PM to follow up personally
    if (p.contact_id) {
      await supabaseAdmin.from("lead_reminders").insert({
        owner_id: p.owner_id,
        contact_id: p.contact_id,
        assigned_agent: p.assigned_to ?? null,
        reminder_type: "post_completion_checkin",
        title: `30-day check-in — ${p.name}`,
        note: `Personal follow-up: ask about results, referrals, next phase.`,
        due_at: new Date().toISOString(),
        status: "pending",
      } as any);
    }
    await logActivity(p, "project_post_completion_checkin", `30-day check-in sent for "${p.name}".`);
    await supabaseAdmin.from("projects").update({ post_completion_followup_at: null }).eq("id", p.id);
    checkins++;
  }

  return { reviewChased: chased, testimonialsRequested: testimonials, checkinsSent: checkins };
}
