// Centralized CRM stage automation + cross-entity hooks.
// All functions are idempotent and only ever advance pipeline stages forward.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { generateProposalDraft } from "./proposals.server";
import { runWorkflowsForEvent } from "./workflows.server";
import { emitNotification } from "./notifications.server";

export const STAGE_ORDER = [
  "new",
  "contacted",
  "qualified",
  "appointment_scheduled",
  "proposal_sent",
  "invoice_sent",
  "deposit_paid",
  "project_active",
  "won",
  "lost",
] as const;
export type Stage = (typeof STAGE_ORDER)[number];

function rank(stage: string | null | undefined): number {
  const idx = STAGE_ORDER.indexOf((stage ?? "new") as Stage);
  return idx < 0 ? 0 : idx;
}

function randToken(len = 24) {
  const a = new Uint8Array(len);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function logActivity(ownerId: string, contactId: string, activity_type: string, description: string, metadata: any = {}) {
  try {
    await supabaseAdmin.from("lead_activities").insert({
      owner_id: ownerId, contact_id: contactId, activity_type, description, metadata,
    });
  } catch {}
}

/** Move a contact forward in the pipeline. Never moves backward. Skips "lost". */
export async function advanceStage(contactId: string, newStage: Stage): Promise<boolean> {
  const { data: c } = await supabaseAdmin.from("contacts")
    .select("id, owner_id, lead_stage").eq("id", contactId).maybeSingle();
  if (!c) return false;
  if (c.lead_stage === "lost" || c.lead_stage === "won") return false;
  if (rank(newStage) <= rank(c.lead_stage)) return false;
  await supabaseAdmin.from("contacts").update({ lead_stage: newStage }).eq("id", contactId);
  console.log(`[crm-automation] advanceStage contact=${contactId} ${c.lead_stage} → ${newStage}`);
  await logActivity(c.owner_id, contactId, "stage_changed", `Stage → ${newStage}`, { from: c.lead_stage, to: newStage });
  try {
    await runWorkflowsForEvent(c.owner_id, "lead_stage_changed", {
      contactId,
      contact: { ...c, lead_stage: newStage },
      payload: { new_stage: newStage, previous_stage: c.lead_stage },
    });
  } catch (e) {
    console.error("[crm-automation] workflow trigger failed", e);
  }
  return true;
}

/** Mark the lead as contacted after the first outbound AI reply. */
export async function onContactedFirstReply(contactId: string) {
  await advanceStage(contactId, "contacted");
}

/** After Calendly / inbound calendar event ties to a contact. */
export async function onAppointmentBooked(contactId: string) {
  console.log(`[crm-automation] onAppointmentBooked contact=${contactId}`);
  await advanceStage(contactId, "appointment_scheduled");
}

/**
 * When all qualifying fields are collected, auto-generate a draft proposal
 * (one per contact) and advance the stage.
 */
export async function onLeadQualified(ownerId: string, contactId: string) {
  console.log(`[crm-automation] onLeadQualified contact=${contactId}`);
  await advanceStage(contactId, "qualified");

  // Idempotent: skip if a proposal already exists for this contact.
  const { data: existing } = await supabaseAdmin.from("proposals")
    .select("id").eq("contact_id", contactId).limit(1).maybeSingle();
  if (existing) return { proposalId: existing.id, created: false };

  const { data: contact } = await supabaseAdmin.from("contacts")
    .select("name, lead_data, service_interest, deal_value, currency").eq("id", contactId).maybeSingle();
  const lead = (contact?.lead_data as Record<string, any>) ?? {};
  const clientName = lead.full_name || contact?.name || "Client";
  const service = lead.project_type || contact?.service_interest || "Project";
  const brief = [
    `Client: ${clientName}`,
    `Service: ${service}`,
    lead.property_address ? `Address: ${lead.property_address}` : "",
    lead.budget ? `Budget: ${lead.budget}` : "",
    lead.preferred_start_date ? `Preferred start: ${lead.preferred_start_date}` : "",
    lead.notes ? `Notes: ${lead.notes}` : "",
  ].filter(Boolean).join("\n");

  let content_md = "";
  try {
    content_md = await generateProposalDraft(ownerId, {
      title: `${service} — ${clientName}`,
      contactId,
      brief,
    });
  } catch {
    content_md = `# ${service} — ${clientName}\n\n${brief}\n\n_Draft auto-generated; please refine._`;
  }

  // Parse numeric budget like "$25,000" or "25000 USD" → cents.
  const budgetStr = String(lead.budget ?? "");
  const numMatch = budgetStr.replace(/[, ]/g, "").match(/(\d+(?:\.\d+)?)/);
  const amountCents = numMatch ? Math.round(parseFloat(numMatch[1]) * 100) : null;

  const { data: proposal } = await supabaseAdmin.from("proposals").insert({
    owner_id: ownerId,
    contact_id: contactId,
    title: `${service} — ${clientName}`,
    content_md,
    amount_cents: amountCents,
    currency: (contact?.currency || "USD").toUpperCase(),
    status: "sent",
    sent_at: new Date().toISOString(),
    public_token: randToken(24),
  }).select("id").single();

  console.log(`[crm-automation] Proposal Created proposal=${proposal?.id} contact=${contactId}`);
  await advanceStage(contactId, "proposal_sent");
  await logActivity(ownerId, contactId, "proposal_created", "Proposal Created after qualification", { proposalId: proposal?.id });
  await logActivity(ownerId, contactId, "proposal_generated", "Proposal auto-generated after qualification", { proposalId: proposal?.id });
  return { proposalId: proposal?.id, created: true };
}

/**
 * When a proposal is accepted (signed via public link or marked accepted in CRM),
 * auto-create a 30% deposit invoice and advance the stage.
 */
export async function onProposalAccepted(proposalId: string) {
  console.log(`[crm-automation] onProposalAccepted proposal=${proposalId}`);
  const { data: prop } = await supabaseAdmin.from("proposals")
    .select("id, owner_id, contact_id, title, amount_cents, currency").eq("id", proposalId).maybeSingle();
  if (!prop || !prop.contact_id) {
    console.warn(`[crm-automation] onProposalAccepted: proposal or contact missing`);
    return { ok: false };
  }

  console.log(`[crm-automation] Proposal Accepted proposal=${proposalId} contact=${prop.contact_id}`);
  await logActivity(prop.owner_id, prop.contact_id, "proposal_accepted", `Proposal Accepted: ${prop.title}`, { proposalId });
  await emitNotification({
    ownerId: prop.owner_id,
    type: "system",
    title: "Proposal accepted",
    body: `Proposal accepted: ${prop.title}`,
    metadata: { proposalId, contactId: prop.contact_id },
  });

  // Idempotent: skip if a deposit invoice already exists for this proposal/contact.
  const { data: existingInv } = await supabaseAdmin.from("invoices")
    .select("id").eq("contact_id", prop.contact_id)
    .like("notes", `%proposal:${proposalId}%`).limit(1).maybeSingle();
  if (existingInv) {
    await advanceStage(prop.contact_id, "invoice_sent");
    console.log(`[crm-automation] Invoice Sent invoice=${existingInv.id} proposal=${proposalId}`);
    return { ok: true, invoiceId: existingInv.id, created: false };
  }

  const total = Number(prop.amount_cents ?? 0);
  const depositCents = total > 0 ? Math.round(total * 0.3) : 0;

  const { data: inv } = await supabaseAdmin.from("invoices").insert({
    owner_id: prop.owner_id,
    contact_id: prop.contact_id,
    amount_cents: depositCents,
    currency: prop.currency || "USD",
    status: "sent",
    sent_at: new Date().toISOString(),
    line_items: [{ description: `Deposit (30%) — ${prop.title}`, amount_cents: depositCents, quantity: 1 }],
    notes: `Auto-generated deposit invoice for proposal:${proposalId}`,
  }).select("id").single();

  await advanceStage(prop.contact_id, "invoice_sent");
  console.log(`[crm-automation] Invoice Generated invoice=${inv?.id} proposal=${proposalId}`);
  await logActivity(prop.owner_id, prop.contact_id, "invoice_generated", "Invoice Generated: deposit invoice auto-created after proposal acceptance", { invoiceId: inv?.id, proposalId });
  console.log(`[crm-automation] Invoice Sent invoice=${inv?.id} proposal=${proposalId}`);
  await logActivity(prop.owner_id, prop.contact_id, "invoice_sent", "Invoice Sent after proposal acceptance", { invoiceId: inv?.id, proposalId });
  return { ok: true, invoiceId: inv?.id, created: true };
}

/** When a proposal is rejected by the client (public link or CRM). */
export async function onProposalRejected(proposalId: string, reason: string | null = null) {
  console.log(`[crm-automation] onProposalRejected proposal=${proposalId}`);
  const { data: prop } = await supabaseAdmin.from("proposals")
    .select("id, owner_id, contact_id, title").eq("id", proposalId).maybeSingle();
  if (!prop || !prop.contact_id) return { ok: false };
  await logActivity(prop.owner_id, prop.contact_id, "proposal_rejected",
    `Proposal Rejected: ${prop.title}`, { proposalId, reason });
  await emitNotification({
    ownerId: prop.owner_id,
    type: "system",
    title: "Proposal rejected",
    body: `Proposal rejected: ${prop.title}${reason ? ` — ${reason}` : ""}`,
    metadata: { proposalId, contactId: prop.contact_id, reason },
  });
  return { ok: true };
}

/**
 * When a deposit invoice is marked paid, auto-create a project,
 * link the related entities, and flip the stage to "project_active".
 */
export async function onInvoicePaid(ownerId: string, invoiceId: string) {
  console.log(`[crm-automation] onInvoicePaid fired invoice=${invoiceId}`);
  const { data: inv } = await supabaseAdmin.from("invoices")
    .select("id, contact_id, amount_cents, currency, notes").eq("id", invoiceId).maybeSingle();
  if (!inv || !inv.contact_id) {
    console.warn(`[crm-automation] onInvoicePaid: invoice or contact missing`);
    return { ok: false };
  }

  await advanceStage(inv.contact_id, "deposit_paid");

  // Pull related context: contact, latest proposal, latest appointment.
  const { data: contact } = await supabaseAdmin.from("contacts")
    .select("id, owner_id, name, email, phone, lead_data, service_interest, assigned_agent").eq("id", inv.contact_id).maybeSingle();
  const lead = (contact?.lead_data as Record<string, any>) ?? {};
  const clientName = lead.full_name || contact?.name || "Client";
  const service = lead.project_type || contact?.service_interest || "Project";
  const budget = lead.budget ?? null;
  const { data: proposal } = await supabaseAdmin.from("proposals")
    .select("id, title, amount_cents").eq("contact_id", inv.contact_id)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  const { data: appointment } = await supabaseAdmin.from("appointments")
    .select("id, scheduled_at").eq("contact_id", inv.contact_id)
    .order("scheduled_at", { ascending: false }).limit(1).maybeSingle();

  // Idempotent: don't create a duplicate project for this contact.
  const { data: existingProject } = await supabaseAdmin.from("projects")
    .select("id").eq("contact_id", inv.contact_id).limit(1).maybeSingle();
  let projectId = existingProject?.id ?? null;
  let created = false;

  if (!projectId) {
    const description = [
      `Client: ${clientName}`,
      contact?.phone ? `Phone: ${contact.phone}` : "",
      contact?.email ? `Email: ${contact.email}` : "",
      `Service: ${service}`,
      budget ? `Budget: ${budget}` : "",
      appointment ? `Appointment: ${appointment.scheduled_at}` : "",
      proposal ? `Proposal: ${proposal.title}` : "",
      `Invoice: ${invoiceId}`,
    ].filter(Boolean).join("\n");

    const { data: project, error: projErr } = await supabaseAdmin.from("projects").insert({
      owner_id: ownerId,
      contact_id: inv.contact_id,
      name: `${service} — ${clientName}`,
      description,
      status: "active",
      priority: "medium",
      assigned_to: contact?.assigned_agent ?? ownerId,
      project_value_cents: Number(inv.amount_cents ?? 0),
      currency: inv.currency || "USD",
    }).select("id").single();
    if (projErr) console.error(`[crm-automation] project insert failed`, projErr);
    projectId = project?.id ?? null;
    created = true;
    await logActivity(ownerId, inv.contact_id, "project_created",
      "Project auto-created after deposit payment",
      { projectId, invoiceId, proposalId: proposal?.id, appointmentId: appointment?.id, assignedTo: contact?.assigned_agent ?? ownerId });
  }

  await advanceStage(inv.contact_id, "project_active");
  await advanceStage(inv.contact_id, "won");
  await logActivity(ownerId, inv.contact_id, "lead_won", "Lead moved to Won after deposit payment", { invoiceId, projectId });
  console.log(`[crm-automation] onInvoicePaid done project=${projectId} stage=won`);
  return { ok: true, projectId, created };
}
