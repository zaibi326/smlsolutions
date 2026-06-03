// Proposals: list, create, generate via AI, send (mark sent + return public link).
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { generateProposalDraft } from "./proposals.server";

function randToken(len = 32) {
  const a = new Uint8Array(len);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

export const listProposals = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("proposals")
      .select("*, contacts(id, name, email)")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return { proposals: data ?? [] };
  });

export const createProposal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    contact_id?: string;
    title: string;
    content_md?: string;
    amount_cents?: number;
    currency?: string;
    use_ai?: boolean;
    brief?: string;
  }) => d)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    let content_md = data.content_md ?? "";
    if (data.use_ai) {
      content_md = await generateProposalDraft(userId, {
        title: data.title,
        contactId: data.contact_id,
        brief: data.brief ?? "",
      });
    }
    const { data: row, error } = await supabase
      .from("proposals")
      .insert({
        owner_id: userId,
        contact_id: data.contact_id ?? null,
        title: data.title.slice(0, 200),
        content_md,
        amount_cents: data.amount_cents ?? null,
        currency: (data.currency ?? "USD").toUpperCase(),
        public_token: randToken(24),
        status: "draft",
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    if (row?.contact_id) {
      try {
        await supabase.from("lead_activities").insert({
          owner_id: userId, contact_id: row.contact_id,
          activity_type: "proposal_generated",
          description: `Proposal created: ${row.title}`,
          metadata: { proposalId: row.id },
        });
      } catch {}
    }
    return { proposal: row };
  });

export const sendProposal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase
      .from("proposals")
      .update({ status: "sent", sent_at: new Date().toISOString() })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

const ACCEPT_STATUSES = new Set(["accepted", "approved", "signed"]);

export const updateProposalStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; status: "draft" | "sent" | "accepted" | "approved" | "signed" | "rejected"; signer_name?: string }) => d)
  .handler(async ({ context, data }) => {
    const patch: { status: string; sent_at?: string; signed_at?: string; signer_name?: string } = { status: data.status };
    if (data.status === "sent") patch.sent_at = new Date().toISOString();
    if (ACCEPT_STATUSES.has(data.status)) {
      patch.signed_at = new Date().toISOString();
      if (data.signer_name) patch.signer_name = data.signer_name;
    }
    const { error } = await context.supabase.from("proposals").update(patch).eq("id", data.id);
    if (error) throw new Error(error.message);
    if (ACCEPT_STATUSES.has(data.status)) {
      try {
        const { onProposalAccepted } = await import("@/lib/crm-automation.server");
        await onProposalAccepted(data.id);
      } catch (e) { console.error("[crm-automation] updateProposalStatus → onProposalAccepted failed", e); }
    }
    return { ok: true };
  });

export const acceptProposal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; signer_name?: string }) => d)
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase
      .from("proposals")
      .update({ status: "accepted", signed_at: new Date().toISOString(), signer_name: data.signer_name ?? null })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    try {
      const { onProposalAccepted } = await import("@/lib/crm-automation.server");
      await onProposalAccepted(data.id);
    } catch (e) { console.error("[crm-automation] onProposalAccepted failed", e); }
    return { ok: true };
  });

export const deleteProposal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase.from("proposals").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
