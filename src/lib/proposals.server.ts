// Server-only proposal generation using Lovable AI Gateway.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export async function generateProposalDraft(
  ownerId: string,
  args: { title: string; contactId?: string; brief: string },
): Promise<string> {
  const apiKey = process.env.LOVABLE_API_KEY;
  if (!apiKey) {
    return fallbackDraft(args.title, args.brief);
  }

  let contactCtx = "";
  if (args.contactId) {
    const { data: c } = await supabaseAdmin
      .from("contacts").select("name, company, notes, tags").eq("id", args.contactId).maybeSingle();
    if (c) contactCtx = `Client: ${c.name ?? ""}${c.company ? ` (${c.company})` : ""}\nNotes: ${c.notes ?? ""}\nTags: ${(c.tags ?? []).join(", ")}`;
  }

  const { data: biz } = await supabaseAdmin
    .from("business_profiles").select("business_name, services_offered, tone").eq("owner_id", ownerId).maybeSingle();

  const system = `You are a senior sales consultant drafting a concise, professional client proposal in Markdown.
Output strictly Markdown with sections: Overview, Scope of Work, Deliverables, Timeline, Investment, Next Steps.
Keep it under 600 words. Be specific and confident. No placeholders like "[insert]".`;
  const user = `Title: ${args.title}
Brief: ${args.brief}
${contactCtx}
${biz ? `Vendor: ${biz.business_name ?? ""}\nServices: ${biz.services_offered ?? ""}\nTone: ${biz.tone ?? "professional"}` : ""}`;

  try {
    const r = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
      }),
    });
    if (!r.ok) throw new Error(`AI ${r.status}`);
    const j = await r.json() as { choices?: Array<{ message?: { content?: string } }> };
    return j.choices?.[0]?.message?.content?.trim() || fallbackDraft(args.title, args.brief);
  } catch (e) {
    console.error("[proposals] AI draft failed:", e);
    return fallbackDraft(args.title, args.brief);
  }
}

function fallbackDraft(title: string, brief: string) {
  return `# ${title}

## Overview
${brief || "Proposal overview goes here."}

## Scope of Work
- TBD

## Deliverables
- TBD

## Timeline
- TBD

## Investment
- TBD

## Next Steps
Reply to this proposal or sign to accept.`;
}

// TODO Phase 12+: PDF export, template library, version history.
