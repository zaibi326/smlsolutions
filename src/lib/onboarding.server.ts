// Client onboarding engine.
// Detects contacts that just became won (lead_stage='won') and have no
// onboarding project yet. Auto-creates a project with default tasks,
// notifies the workspace, and sends an onboarding email to the customer.
// Dedupe marker: lead_activities row with activity_type='onboarding_started'.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendOwnerEmail } from "@/lib/email-sender.server";
import { sendOwnerWhatsApp } from "@/lib/whatsapp-sender.server";
import { emitNotification } from "@/lib/notifications.server";

const ONBOARDING_TASKS = [
  "Kickoff call",
  "Send welcome packet",
  "Collect requirements & assets",
  "Account & environment setup",
  "Internal kickoff with project team",
  "Week 1 check-in",
];

export async function runClientOnboarding(limit = 25) {
  const { data: wonContacts } = await supabaseAdmin
    .from("contacts")
    .select("id, owner_id, name, email, phone, assigned_agent, service_interest, deal_value, currency")
    .eq("lead_stage", "won")
    .order("updated_at", { ascending: false })
    .limit(limit);

  let onboarded = 0, skipped = 0;
  for (const c of wonContacts ?? []) {
    // Dedupe: if onboarding_started activity exists, skip.
    const { data: marker } = await supabaseAdmin
      .from("lead_activities")
      .select("id")
      .eq("contact_id", c.id)
      .eq("activity_type", "onboarding_started")
      .limit(1)
      .maybeSingle();
    if (marker) { skipped++; continue; }

    // 1) Create project (assigned to the existing assigned_agent if any).
    const projectName = c.service_interest
      ? `${c.name || "Client"} — ${c.service_interest}`
      : `${c.name || "Client"} onboarding`;
    const { data: proj, error: projErr } = await supabaseAdmin
      .from("projects").insert({
        owner_id: c.owner_id,
        contact_id: c.id,
        assigned_to: c.assigned_agent ?? null,
        name: projectName,
        description: `Auto-created onboarding project for ${c.name || c.email || c.phone || "new client"}.`,
        status: "active",
        priority: "high",
      }).select("id").single();
    if (projErr || !proj) {
      console.error("[onboarding] project create failed:", projErr?.message);
      continue;
    }

    // 2) Default checklist.
    await supabaseAdmin.from("project_tasks").insert(
      ONBOARDING_TASKS.map((title) => ({
        project_id: proj.id,
        owner_id: c.owner_id,
        title,
        status: "todo",
        assignee: c.assigned_agent ?? null,
      })),
    );

    // 3) Marker activity so we don't re-onboard.
    await supabaseAdmin.from("lead_activities").insert({
      owner_id: c.owner_id,
      contact_id: c.id,
      activity_type: "onboarding_started",
      description: `Onboarding project created: ${projectName}`,
      metadata: { project_id: proj.id, assigned_agent: c.assigned_agent } as any,
    });

    // 4) Internal notification to workspace + assigned agent reference.
    await emitNotification({
      ownerId: c.owner_id,
      type: "system",
      title: `🎉 New client onboarded: ${c.name || c.phone || "client"}`,
      body: `Project "${projectName}" created with ${ONBOARDING_TASKS.length} onboarding tasks.`,
      link: `/projects?focus=${proj.id}`,
      metadata: { project_id: proj.id, contact_id: c.id, assigned_agent: c.assigned_agent },
    });

    // 5) Customer onboarding email + WhatsApp (best-effort).
    if (c.email) {
      await sendOwnerEmail(c.owner_id, c.email, `Welcome aboard — let's get started`, {
        text: `Hi ${c.name || "there"},\n\nThanks for choosing us! Your account is now active and we've set up your onboarding plan.\n\nNext steps:\n• Kickoff call (we'll reach out to schedule)\n• Share requirements & any assets we'll need\n• Your dedicated project lead will be in touch within 1 business day\n\nReply to this email any time — we're here to help.`,
      });
    }
    if (c.phone) {
      try {
        await sendOwnerWhatsApp(c.owner_id, c.phone,
          `Hi ${c.name || "there"} 🎉 Welcome aboard! Your onboarding has started — your project lead will reach out within 1 business day to schedule the kickoff call.`,
        );
      } catch (e) {
        console.warn("[onboarding] WA welcome skipped:", (e as Error).message);
      }
    }

    onboarded++;
  }

  return { onboarded, skipped };
}
