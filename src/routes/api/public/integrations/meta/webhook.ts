// Meta Messenger + Instagram DM webhook.
// GET = subscribe verification (match verify_token stored on integration.config).
// POST = inbound message → contact + conversation + message (channel routed),
// then optional AI auto-reply via FB Graph API.
import { createFileRoute } from "@tanstack/react-router";
import { verifyMetaSignature } from "@/lib/webhook-verify.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { generateAIResponse, DEFAULT_ERP_TAX_PROMPT } from "@/lib/ai.server";

async function log(ownerId: string, level: string, message: string, metadata: any = {}) {
  try {
    await supabaseAdmin.from("provider_logs").insert({
      owner_id: ownerId, level, source: "meta", message, metadata,
    });
  } catch {}
}

async function sendMessengerReply(pageToken: string, recipientId: string, text: string, platform: "facebook" | "instagram") {
  const url = platform === "instagram"
    ? `https://graph.facebook.com/v20.0/me/messages?access_token=${encodeURIComponent(pageToken)}`
    : `https://graph.facebook.com/v20.0/me/messages?access_token=${encodeURIComponent(pageToken)}`;
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      recipient: { id: recipientId },
      messaging_type: "RESPONSE",
      message: { text: text.slice(0, 2000) },
    }),
  });
  if (!r.ok) {
    const body = await r.text();
    throw new Error(`meta_send_${r.status}: ${body.slice(0, 160)}`);
  }
}

async function findIntegrationByPageId(pageId: string) {
  const { data } = await supabaseAdmin.from("integrations").select("*")
    .eq("provider", "meta_messenger");
  return (data ?? []).find((row: any) => {
    const cfg = (row.config ?? {}) as any;
    return String(cfg.page_id ?? "") === pageId || String(cfg.ig_business_account_id ?? "") === pageId;
  });
}

async function getOrCreateContact(ownerId: string, externalId: string, channel: string, name?: string) {
  const { data: existing } = await supabaseAdmin.from("contacts").select("*")
    .eq("owner_id", ownerId).eq("external_id", externalId).maybeSingle();
  if (existing) return existing;
  const { data: created } = await supabaseAdmin.from("contacts")
    .insert({ owner_id: ownerId, external_id: externalId, channel, name: name || `${channel}:${externalId}`, phone: `${channel}_${externalId}` })
    .select("*").single();
  return created!;
}

async function getOrCreateConversation(ownerId: string, contactId: string, channel: string) {
  const { data: existing } = await supabaseAdmin.from("conversations").select("*")
    .eq("owner_id", ownerId).eq("contact_id", contactId).maybeSingle();
  if (existing) {
    if (existing.channel !== channel) {
      await supabaseAdmin.from("conversations").update({ channel }).eq("id", existing.id);
    }
    return existing;
  }
  const { data: created } = await supabaseAdmin.from("conversations")
    .insert({ owner_id: ownerId, contact_id: contactId, channel }).select("*").single();
  return created!;
}

async function handleInboundMessage(args: {
  ownerId: string; integ: any; senderId: string;
  text: string; platform: "facebook" | "instagram"; providerMessageId?: string;
}) {
  const { ownerId, integ, senderId, text, platform, providerMessageId } = args;
  const contact = await getOrCreateContact(ownerId, senderId, platform);
  const convo = await getOrCreateConversation(ownerId, contact.id, platform);

  const { error: insErr } = await supabaseAdmin.from("messages").insert({
    conversation_id: convo.id, owner_id: ownerId, direction: "inbound", sender: "contact",
    type: "text", content: text || "[empty message]", status: "delivered",
    provider_message_id: providerMessageId ?? null,
  });
  if (insErr && (insErr as any).code === "23505") return; // duplicate webhook
  if (insErr) throw insErr;

  await supabaseAdmin.from("conversations").update({
    last_message_at: new Date().toISOString(),
    last_message_preview: (text || "").slice(0, 120),
    unread_count: (convo.unread_count ?? 0) + 1,
  }).eq("id", convo.id);
  await supabaseAdmin.from("integrations").update({
    last_tested_at: new Date().toISOString(),
    config: { ...(integ.config ?? {}), last_inbound_at: new Date().toISOString() },
  }).eq("id", integ.id);
  await log(ownerId, "info", `📥 Inbound ${platform} message from ${senderId}`, { preview: (text || "").slice(0, 120) });

  if (convo.mode !== "ai") return;

  // Compose system prompt with business context (lightweight version)
  const { data: biz } = await supabaseAdmin.from("business_profiles").select("*").eq("owner_id", ownerId).maybeSingle();
  const { data: active } = await supabaseAdmin.from("ai_prompts")
    .select("system_prompt, model").eq("owner_id", ownerId).eq("is_active", true).maybeSingle();
  const { data: settings } = await supabaseAdmin.from("whatsapp_settings").select("*").eq("owner_id", ownerId).maybeSingle();
  const { data: hist } = await supabaseAdmin.from("messages").select("direction, content")
    .eq("conversation_id", convo.id).order("created_at", { ascending: true }).limit(30);

  const sysParts: string[] = [active?.system_prompt ?? DEFAULT_ERP_TAX_PROMPT];
  if (biz?.business_name) sysParts.unshift(`You represent ${biz.business_name}. Reply in ${biz.ai_language || "English"} with a ${biz.ai_tone || "friendly"} tone. Channel: ${platform}.`);
  const aiMessages = [
    { role: "system" as const, content: sysParts.join("\n\n") },
    ...(hist ?? []).map((m) => ({
      role: (m.direction === "inbound" ? "user" : "assistant") as "user" | "assistant",
      content: m.content ?? "",
    })),
  ];

  let reply = "";
  try {
    reply = await generateAIResponse(aiMessages, {
      ai_provider: settings?.ai_provider ?? "lovable",
      ai_api_key: settings?.ai_api_key ?? null,
      ai_model: active?.model || settings?.ai_model || "google/gemini-3-flash-preview",
    });
  } catch (e: any) {
    await log(ownerId, "error", `AI reply failed: ${e.message}`);
    return;
  }
  if (!reply.trim()) return;

  try {
    await sendMessengerReply(integ.config.page_access_token, senderId, reply, platform);
    await supabaseAdmin.from("messages").insert({
      conversation_id: convo.id, owner_id: ownerId, direction: "outbound", sender: "ai",
      type: "text", content: reply, status: "sent",
    });
    await supabaseAdmin.from("conversations").update({
      last_message_at: new Date().toISOString(),
      last_message_preview: reply.slice(0, 120),
    }).eq("id", convo.id);
    await log(ownerId, "info", `✅ AI replied via ${platform}`, { preview: reply.slice(0, 160) });
  } catch (e: any) {
    await log(ownerId, "error", `Send failed: ${e.message}`);
  }
}

export const Route = createFileRoute("/api/public/integrations/meta/webhook")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const mode = url.searchParams.get("hub.mode");
        const token = url.searchParams.get("hub.verify_token");
        const challenge = url.searchParams.get("hub.challenge");

        if (!mode && !token && !challenge) {
          return new Response("Meta DM webhook live.", { status: 200 });
        }
        if (mode !== "subscribe" || !token) return new Response("Forbidden", { status: 403 });

        const { data: rows } = await supabaseAdmin.from("integrations").select("*")
          .eq("provider", "meta_messenger");
        const match: any = (rows ?? []).find((r: any) => (r.config as any)?.verify_token === token);
        if (!match) return new Response("Forbidden", { status: 403 });

        await supabaseAdmin.from("integrations").update({
          status: "connected", is_connected: true, last_error: null,
          last_tested_at: new Date().toISOString(),
          config: { ...(match.config ?? {}), webhook_verified_at: new Date().toISOString() },
        }).eq("id", match.id);
        await log(match.owner_id, "info", "✅ Meta webhook verified");
        return new Response(challenge ?? "ok", { status: 200, headers: { "Content-Type": "text/plain" } });
      },

      POST: async ({ request }) => {
        try {
          const rawBody = await request.text();
          const secret = process.env.META_APP_SECRET;
          if (secret && !verifyMetaSignature(rawBody, request.headers.get("x-hub-signature-256"), secret)) {
            return new Response("Forbidden", { status: 403 });
          }
          const body = JSON.parse(rawBody);
          const entries = body?.entry ?? [];
          for (const entry of entries) {
            // Messenger format
            for (const msg of entry.messaging ?? []) {
              const pageId = entry.id;
              const integ = await findIntegrationByPageId(pageId);
              if (!integ) continue;
              const senderId = msg.sender?.id;
              if (!senderId || senderId === pageId) continue; // skip echoes
              const text = msg.message?.text ?? "";
              if (!text) continue;
              await handleInboundMessage({
                ownerId: integ.owner_id, integ, senderId, text,
                platform: (integ.config as any)?.ig_business_account_id === pageId ? "instagram" : "facebook",
                providerMessageId: msg.message?.mid,
              });
            }
            // Instagram changes format
            for (const change of entry.changes ?? []) {
              if (change.field !== "messages") continue;
              const value = change.value ?? {};
              const pageId = entry.id;
              const integ = await findIntegrationByPageId(pageId);
              if (!integ) continue;
              const senderId = value.from?.id;
              const text = value.message?.text ?? "";
              if (!senderId || !text) continue;
              await handleInboundMessage({
                ownerId: integ.owner_id, integ, senderId, text,
                platform: "instagram", providerMessageId: value.message?.mid,
              });
            }
          }
          return new Response("ok", { status: 200 });
        } catch (e) {
          console.error("Meta webhook error:", e);
          return new Response("ok", { status: 200 });
        }
      },
    },
  },
});
