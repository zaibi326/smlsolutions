// Lead scoring + qualification automation.
// Computes a 0–100 score from signals (identity completeness, engagement,
// stage progression, recent activity) and derives a qualification bucket:
//   cold  (0–24) | warm (25–54) | hot (55–79) | qualified (80–100)
// Safe to call from cron, triggers, or server functions — best-effort.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type Qualification = "cold" | "warm" | "hot" | "qualified";

const STAGE_POINTS: Record<string, number> = {
  new: 5,
  contacted: 15,
  qualified: 35,
  appointment_scheduled: 45,
  proposal_sent: 55,
  invoice_sent: 70,
  deposit_paid: 85,
  project_active: 90,
  won: 100,
  lost: 0,
};

const ACTIVITY_POINTS: Record<string, number> = {
  inbound_reply: 8,
  appointment_booked: 20,
  proposal_viewed: 10,
  proposal_accepted: 25,
  invoice_paid: 30,
  lead_won: 40,
  stage_changed: 3,
  followup_sent: -1, // slight penalty for repeated nurture without reply
};

export function qualificationFor(score: number): Qualification {
  if (score >= 80) return "qualified";
  if (score >= 55) return "hot";
  if (score >= 25) return "warm";
  return "cold";
}

export async function recomputeLeadScore(contactId: string): Promise<{ score: number; qualification: Qualification } | null> {
  try {
    const { data: contact } = await supabaseAdmin
      .from("contacts")
      .select("id, owner_id, email, phone, lead_stage, service_interest, deal_value, last_contacted_at")
      .eq("id", contactId)
      .maybeSingle();
    if (!contact) return null;

    let score = STAGE_POINTS[contact.lead_stage as string] ?? 5;

    // Identity completeness
    if (contact.email) score += 4;
    if (contact.phone) score += 4;
    if (contact.service_interest) score += 3;
    if ((contact.deal_value ?? 0) > 0) score += 4;

    // Recent activity (last 30 days)
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const { data: acts } = await supabaseAdmin
      .from("lead_activities")
      .select("activity_type, created_at")
      .eq("contact_id", contactId)
      .gte("created_at", since)
      .limit(50);
    for (const a of acts ?? []) {
      score += ACTIVITY_POINTS[a.activity_type as string] ?? 0;
    }

    // Recency bonus/penalty
    if (contact.last_contacted_at) {
      const days = (Date.now() - new Date(contact.last_contacted_at).getTime()) / (24 * 60 * 60 * 1000);
      if (days < 2) score += 5;
      else if (days > 14) score -= 5;
    }

    score = Math.max(0, Math.min(100, Math.round(score)));
    const qualification = qualificationFor(score);

    await supabaseAdmin
      .from("contacts")
      .update({ lead_score: score, qualification, updated_at: new Date().toISOString() })
      .eq("id", contactId);

    return { score, qualification };
  } catch (err) {
    console.error("[lead-scoring] recompute failed:", (err as Error).message);
    return null;
  }
}

// Batch recompute for a workspace (cron-callable).
export async function recomputeWorkspaceScores(ownerId: string, limit = 100): Promise<{ updated: number }> {
  const { data: contacts } = await supabaseAdmin
    .from("contacts")
    .select("id")
    .eq("owner_id", ownerId)
    .not("lead_stage", "in", "(lost,won)")
    .order("updated_at", { ascending: true })
    .limit(limit);
  let updated = 0;
  for (const c of contacts ?? []) {
    const r = await recomputeLeadScore(c.id);
    if (r) updated++;
  }
  return { updated };
}

// Global scan: recompute for all active leads across workspaces.
export async function recomputeAllScores(limit = 200): Promise<{ updated: number }> {
  const { data: contacts } = await supabaseAdmin
    .from("contacts")
    .select("id")
    .not("lead_stage", "in", "(lost,won)")
    .order("updated_at", { ascending: true })
    .limit(limit);
  let updated = 0;
  for (const c of contacts ?? []) {
    const r = await recomputeLeadScore(c.id);
    if (r) updated++;
  }
  return { updated };
}
