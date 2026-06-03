/**
 * End-to-end CRM automation flow test.
 *
 * Simulates: Qualified → Proposal → Proposal Accepted → Invoice → Invoice Paid → Project
 * Plus: Calendly → Appointment booked → stage = appointment_scheduled
 *
 * After each transition, verifies:
 *   - the contact's lead_stage advanced correctly
 *   - the expected CRM record was created (proposal, invoice, project, appointment)
 *   - a timeline `lead_activities` entry was logged
 *
 * Usage:
 *   bun run scripts/e2e-crm-flow-test.ts [--owner=<uuid>] [--keep]
 *
 * Requires env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (already set on Lovable Cloud).
 * Without --owner, uses the first profile in the DB.
 * Without --keep, deletes all created records at the end.
 */
import { supabaseAdmin } from "../src/integrations/supabase/client.server";
import {
  onLeadQualified,
  onProposalAccepted,
  onInvoicePaid,
  onAppointmentBooked,
  advanceStage,
} from "../src/lib/crm-automation.server";

const argv = process.argv.slice(2);
const ownerArg = argv.find((a) => a.startsWith("--owner="))?.split("=")[1];
const KEEP = argv.includes("--keep");

const c = {
  ok: (s: string) => console.log(`\x1b[32m✓\x1b[0m ${s}`),
  fail: (s: string) => console.log(`\x1b[31m✗\x1b[0m ${s}`),
  step: (s: string) => console.log(`\n\x1b[36m▶ ${s}\x1b[0m`),
  info: (s: string) => console.log(`  ${s}`),
};

let failures = 0;
function expect(cond: any, msg: string) {
  if (cond) c.ok(msg);
  else { c.fail(msg); failures++; }
}

async function getStage(contactId: string) {
  const { data } = await supabaseAdmin.from("contacts").select("lead_stage").eq("id", contactId).maybeSingle();
  return data?.lead_stage as string | undefined;
}

async function hasActivity(contactId: string, type: string) {
  const { data } = await supabaseAdmin.from("lead_activities")
    .select("id").eq("contact_id", contactId).eq("activity_type", type).limit(1);
  return (data?.length ?? 0) > 0;
}

async function pickOwner(): Promise<string> {
  if (ownerArg) return ownerArg;
  const { data: p } = await supabaseAdmin.from("profiles").select("id").limit(1);
  if (p && p.length > 0) return p[0].id;
  const { data: c2 } = await supabaseAdmin.from("contacts").select("owner_id").limit(1);
  if (c2 && c2.length > 0) return c2[0].owner_id;
  throw new Error("No owner found. Pass --owner=<uuid>.");
}

async function cleanup(contactId: string) {
  await supabaseAdmin.from("lead_activities").delete().eq("contact_id", contactId);
  await supabaseAdmin.from("appointments").delete().eq("contact_id", contactId);
  await supabaseAdmin.from("projects").delete().eq("contact_id", contactId);
  await supabaseAdmin.from("invoices").delete().eq("contact_id", contactId);
  await supabaseAdmin.from("proposals").delete().eq("contact_id", contactId);
  await supabaseAdmin.from("contacts").delete().eq("id", contactId);
}

async function main() {
  const ownerId = await pickOwner();
  c.info(`Owner: ${ownerId}`);

  c.step("Setup: create a fresh test contact with full lead_data");
  const { data: contact, error: cErr } = await supabaseAdmin.from("contacts").insert({
    owner_id: ownerId,
    name: "E2E Test Lead",
    phone: `+1555${Date.now().toString().slice(-7)}`,
    email: `e2e-${Date.now()}@test.local`,
    channel: "whatsapp",
    lead_stage: "contacted",
    service_interest: "Kitchen remodel",
    currency: "USD",
    lead_data: {
      full_name: "Jane Tester",
      phone: "+15555550123",
      email: "jane@test.local",
      property_address: "123 Main St",
      project_type: "Kitchen remodel",
      budget: "$25,000",
      preferred_start_date: "2026-07-15",
    },
  }).select("id").single();
  if (cErr || !contact) throw new Error(`contact insert failed: ${cErr?.message}`);
  const contactId = contact.id;
  c.info(`contact_id=${contactId}`);

  try {
    // 1) Qualified → Proposal
    c.step("1) onLeadQualified → expect stage=proposal_sent + proposal record");
    const q = await onLeadQualified(ownerId, contactId);
    expect(q.proposalId, "proposal was created");
    expect(await getStage(contactId) === "proposal_sent", "stage advanced to proposal_sent");
    expect(await hasActivity(contactId, "proposal_generated"), "activity 'proposal_generated' logged");
    expect(await hasActivity(contactId, "stage_changed"), "activity 'stage_changed' logged");

    // 2) Calendly → Appointment booked
    c.step("2) Simulate Calendly booking → onAppointmentBooked");
    const { data: appt } = await supabaseAdmin.from("appointments").insert({
      owner_id: ownerId, contact_id: contactId,
      title: "Discovery call (Calendly)",
      source: "calendly",
      status: "scheduled",
      scheduled_at: new Date(Date.now() + 86400000).toISOString(),
      duration_minutes: 30,
      customer_email: "jane@test.local",
      external_url: "https://calendly.com/test/event/abc",
      external_event_id: `cal_${Date.now()}`,
    }).select("id").single();
    expect(!!appt?.id, "appointment record created");
    await onAppointmentBooked(contactId);
    // Note: stage won't move backward from proposal_sent → appointment_scheduled.
    // In real flow appt comes BEFORE proposal. Verify guard works:
    expect(await getStage(contactId) === "proposal_sent",
      "advanceStage refused to move backward (proposal_sent > appointment_scheduled)");

    // 3) Proposal Accepted → Invoice
    c.step("3) onProposalAccepted → expect stage=invoice_sent + deposit invoice");
    const r3 = await onProposalAccepted(q.proposalId!);
    expect(r3.ok, "onProposalAccepted ok");
    expect(r3.invoiceId, "deposit invoice was created");
    expect(await getStage(contactId) === "invoice_sent", "stage advanced to invoice_sent");
    expect(await hasActivity(contactId, "invoice_generated"), "activity 'invoice_generated' logged");
    const { data: inv } = await supabaseAdmin.from("invoices").select("amount_cents,currency,status,notes").eq("id", r3.invoiceId!).maybeSingle();
    expect(inv?.amount_cents === Math.round(25000 * 100 * 0.3), `deposit = 30% of $25,000 (got ${inv?.amount_cents})`);
    expect(inv?.status === "sent", "invoice status = sent");
    expect((inv?.notes ?? "").includes(`proposal:${q.proposalId}`), "invoice notes reference proposal");

    // 4) Invoice Paid → Project
    c.step("4) onInvoicePaid → expect stage=project_active + project record");
    const r4 = await onInvoicePaid(ownerId, r3.invoiceId!);
    expect(r4.ok, "onInvoicePaid ok");
    expect(r4.projectId, "project was created");
    expect(await getStage(contactId) === "won", "stage advanced through project_active → won");
    expect(await hasActivity(contactId, "project_created"), "activity 'project_created' logged");
    const { data: proj } = await supabaseAdmin.from("projects").select("name,status,contact_id,project_value_cents").eq("id", r4.projectId!).maybeSingle();
    expect(proj?.contact_id === contactId, "project linked to contact");
    expect(proj?.status === "active", "project status = active");

    // 5) Idempotency checks
    c.step("5) Idempotency: re-run hooks → no duplicates");
    const q2 = await onLeadQualified(ownerId, contactId);
    expect(q2.created === false && q2.proposalId === q.proposalId, "onLeadQualified is idempotent");
    const r3b = await onProposalAccepted(q.proposalId!);
    expect(r3b.created === false, "onProposalAccepted is idempotent");
    const r4b = await onInvoicePaid(ownerId, r3.invoiceId!);
    expect(r4b.created === false && r4b.projectId === r4.projectId, "onInvoicePaid is idempotent");

    // 6) Stage guards
    c.step("6) advanceStage refuses backward moves");
    const moved = await advanceStage(contactId, "qualified");
    expect(moved === false, "cannot move project_active → qualified");

    // Final timeline dump
    c.step("Timeline for contact");
    const { data: acts } = await supabaseAdmin.from("lead_activities")
      .select("activity_type, description, created_at").eq("contact_id", contactId)
      .order("created_at", { ascending: true });
    for (const a of acts ?? []) c.info(`• ${a.activity_type} — ${a.description}`);

  } finally {
    if (!KEEP) {
      c.step("Cleanup");
      await cleanup(contactId);
      c.info("deleted test contact + related records");
    } else {
      c.info(`\n--keep set; contact ${contactId} retained for inspection`);
    }
  }

  console.log("\n" + (failures === 0
    ? "\x1b[32mALL CHECKS PASSED ✓\x1b[0m"
    : `\x1b[31m${failures} CHECK(S) FAILED ✗\x1b[0m`));
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
