// Lightweight click-to-sign for proposals. No third-party dependency.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export async function signProposal(token: string, signerName: string, signerIp: string) {
  if (!signerName || signerName.length < 2 || signerName.length > 120) {
    throw new Error("Invalid signer name");
  }
  const { data: p, error } = await supabaseAdmin
    .from("proposals")
    .select("id, status")
    .eq("public_token", token)
    .maybeSingle();
  if (error || !p) throw new Error("Proposal not found");
  if (p.status === "signed") return { ok: true, alreadySigned: true };

  const { error: uErr } = await supabaseAdmin
    .from("proposals")
    .update({
      status: "signed",
      signed_at: new Date().toISOString(),
      signer_name: signerName.slice(0, 120),
      signer_ip: signerIp.slice(0, 64),
    })
    .eq("id", p.id);
  if (uErr) throw new Error(uErr.message);
  try {
    const { onProposalAccepted } = await import("@/lib/crm-automation.server");
    await onProposalAccepted(p.id);
  } catch (e) { console.error("[crm-automation] signProposal → onProposalAccepted failed", e); }
  return { ok: true };
}

export async function markProposalViewed(token: string) {
  await supabaseAdmin
    .from("proposals")
    .update({ viewed_at: new Date().toISOString() })
    .eq("public_token", token)
    .is("viewed_at", null);
}

// SCAFFOLD — external e-signature providers (DocuSign / HelloSign).
// Today proposals use built-in click-to-sign above. This interface lets us
// swap in a third-party provider in Phase 12+ without changing call sites.
export interface SignatureRequestArgs {
  proposalId: string;
  signerName: string;
  signerEmail: string;
  redirectUrl?: string;
}
export async function requestSignature(_args: SignatureRequestArgs): Promise<{ signingUrl: string } | { skipped: true; reason: string }> {
  return { skipped: true, reason: "external_esign_not_enabled" };
}
