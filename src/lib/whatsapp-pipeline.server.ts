// Shared inbound pipeline for Twilio + Meta with per-conversation debounce, lock,
// merged-message handling, and a drain loop so rapid messages never get dropped.
import { publicLinks } from "./client-details";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  generateAIResponse, analyzeImage, qualifyLead,
  sendTwilioWhatsApp, sendMetaWhatsApp,
  typingDelayMs, DEFAULT_ERP_TAX_PROMPT,
} from "@/lib/ai.server";
import { searchKb } from "@/lib/kb.functions";
import { emitNotification } from "@/lib/notifications.server";
import { validateAIReply } from "@/lib/ai-reply-validator.server";
import { onContactedFirstReply, onLeadQualified } from "@/lib/crm-automation.server";


const DEBOUNCE_MS = 2500;          // merge messages within 2.5s
const LOCK_TTL_MS = 60_000;        // auto-release stale lock after 60s
const AI_TIMEOUT_MS = 45_000;      // hard timeout for a single AI call
const MAX_DRAIN_LOOPS = 6;         // safety cap to avoid runaway loops
// Per-tenant isolation: NO hardcoded booking URL. Each workspace must configure
// its own calendar_settings.booking_url. When missing, AI asks for preferred times
// instead of leaking another tenant's link.
const DEFAULT_BOOKING_URL = "";

type Provider = "twilio" | "meta" | "connector";

export async function log(ownerId: string, level: string, source: string, message: string, metadata: any = {}) {
  try {
    await supabaseAdmin.from("provider_logs").insert({ owner_id: ownerId, level, source, message, metadata });
  } catch {}
}

function buildBusinessSystemPrompt(baseSys: string, biz: any | null): string {
  if (!biz) return baseSys;
  const lines: string[] = [];
  const push = (label: string, val: any) => {
    if (val && String(val).trim()) lines.push(`- ${label}: ${String(val).trim()}`);
  };
  if (biz.business_name) lines.push(`You represent **${biz.business_name}**.`);
  push("Industry", biz.industry);
  push("Tagline", biz.tagline);
  push("About", biz.description);
  push("Services", biz.services);
  push("Pricing", biz.pricing);
  push("FAQs", biz.faqs);
  push("Working hours", biz.working_hours);
  push("Timezone", biz.timezone);
  push("Support email", biz.support_email);
  push("Phone", biz.phone);
  push("Website", biz.website);
  if (biz.social_links && typeof biz.social_links === "object") {
    const social = publicLinks(biz.social_links).map(([k, v]) => `${k}: ${v}`).join(", ");
    if (social) lines.push(`- Social: ${social}`);
  }

  const personality: string[] = [];
  if (biz.ai_tone) personality.push(`tone is ${biz.ai_tone}`);
  // NOTE: We intentionally do NOT inject `biz.ai_language` here. Language is
  // driven entirely by per-conversation detection (see LANGUAGE_LOCK) so that
  // every reply, follow-up, and reminder matches the customer's actual language.
  if (biz.ai_sales_style) personality.push(`sales approach is ${biz.ai_sales_style}`);
  if (biz.ai_response_style) personality.push(`responses are ${biz.ai_response_style}`);

  const blocks: string[] = ["# Business context", ...lines];
  if (personality.length) blocks.push("", "# AI personality", `- ${personality.join("; ")}`);
  if (biz.ai_greeting) blocks.push(`- Opening greeting style: ${biz.ai_greeting}`);
  if (biz.ai_forbidden_topics) blocks.push("", "# Never discuss", biz.ai_forbidden_topics);
  if (biz.ai_extra_instructions) blocks.push("", "# Extra instructions", biz.ai_extra_instructions);

  return `${blocks.join("\n")}\n\n---\n\n${baseSys}`;
}

async function getOrCreateContact(ownerId: string, phone: string) {
  const { data: existing } = await supabaseAdmin.from("contacts").select("*")
    .eq("owner_id", ownerId).eq("phone", phone).maybeSingle();
  if (existing) return existing;
  const { data: created, error: insErr } = await supabaseAdmin.from("contacts")
    .insert({ owner_id: ownerId, phone }).select("*").maybeSingle();
  if (created) return created;
  // Race / unique conflict / RLS — re-fetch.
  const { data: retry } = await supabaseAdmin.from("contacts").select("*")
    .eq("owner_id", ownerId).eq("phone", phone).maybeSingle();
  if (retry) return retry;
  throw new Error(`getOrCreateContact failed for ${phone}: ${insErr?.message ?? "no row returned"}`);
}

async function getOrCreateConversation(ownerId: string, contactId: string) {
  const { data: existing } = await supabaseAdmin.from("conversations").select("*")
    .eq("owner_id", ownerId).eq("contact_id", contactId).maybeSingle();
  if (existing) return existing;
  const { data: created, error: insErr } = await supabaseAdmin.from("conversations")
    .insert({ owner_id: ownerId, contact_id: contactId }).select("*").maybeSingle();
  if (created) return created;
  const { data: retry } = await supabaseAdmin.from("conversations").select("*")
    .eq("owner_id", ownerId).eq("contact_id", contactId).maybeSingle();
  if (retry) return retry;
  throw new Error(`getOrCreateConversation failed for contact ${contactId}: ${insErr?.message ?? "no row returned"}`);
}

/** Atomic lock acquire — only succeeds if lock is free or expired. */
async function tryAcquireLock(convoId: string): Promise<boolean> {
  const newUntil = new Date(Date.now() + LOCK_TTL_MS).toISOString();
  const nowIso = new Date().toISOString();
  const { data } = await supabaseAdmin.from("conversations")
    .update({ ai_lock_until: newUntil })
    .eq("id", convoId)
    .or(`ai_lock_until.is.null,ai_lock_until.lt.${nowIso}`)
    .select("id");
  return !!(data && data.length > 0);
}

async function releaseLock(convoId: string) {
  await supabaseAdmin.from("conversations").update({ ai_lock_until: null }).eq("id", convoId);
}

async function withAITimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return await Promise.race([
    p,
    new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`AI timeout after ${ms}ms`)), ms)),
  ]);
}

const LEAD_FIELD_KEYS = [
  "full_name",
  "phone",
  "email",
  "property_address",
  "project_type",
  "budget",
  "preferred_start_date",
] as const;

function cleanLeadValue(value: any): string | null {
  if (value == null) return null;
  const text = Array.isArray(value) ? value.join(", ") : String(value);
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned || /^unknown|none|n\/?a|null|undefined$/i.test(cleaned)) return null;
  return cleaned;
}

function getKnownLeadFields(contact: any | null): Record<(typeof LEAD_FIELD_KEYS)[number], string> {
  const leadData: Record<string, any> = (contact?.lead_data as any) ?? {};
  return {
    full_name: cleanLeadValue(leadData.full_name ?? leadData.name ?? contact?.name) ?? "",
    phone: cleanLeadValue(contact?.phone ?? leadData.phone) ?? "",
    email: cleanLeadValue(contact?.email ?? leadData.email) ?? "",
    property_address: cleanLeadValue(leadData.property_address ?? leadData.address) ?? "",
    project_type: cleanLeadValue(leadData.project_type ?? contact?.service_interest) ?? "",
    budget: cleanLeadValue(leadData.budget) ?? "",
    preferred_start_date: cleanLeadValue(leadData.preferred_start_date ?? leadData.start_date) ?? "",
  };
}

function allRequiredLeadFieldsPresent(fields: Record<string, any>) {
  return LEAD_FIELD_KEYS.every((key) => !!cleanLeadValue(fields[key]));
}

function toChatHistory(messages: any[]) {
  return (messages ?? []).map((m) => ({
    role: (m.direction === "inbound" ? "user" : "assistant") as "user" | "assistant",
    content: m.transcription ? `[voice] ${m.transcription}` : (m.content ?? ""),
  }));
}

async function persistLeadMemoryFromQualification(opts: {
  ownerId: string; contactId: string; convoId: string; contact: any; q: any;
}) {
  const { ownerId, contactId, convoId, contact, q } = opts;
  const prevLeadData: Record<string, any> = ((contact as any)?.lead_data as any) ?? {};
  const ex = (q?.extracted ?? {}) as Record<string, any>;
  const incoming: Record<string, any> = {
    full_name: ex.full_name ?? ex.name,
    phone: ex.phone ?? contact?.phone,
    email: ex.email,
    property_address: ex.property_address ?? ex.address,
    project_type: ex.project_type ?? q?.service_interest,
    budget: ex.budget,
    preferred_start_date: ex.preferred_start_date ?? ex.start_date ?? ex.timeline,
  };

  const mergedLead = { ...prevLeadData };
  let changed = false;
  for (const key of LEAD_FIELD_KEYS) {
    const cleaned = cleanLeadValue(incoming[key]);
    if (cleaned && mergedLead[key] !== cleaned) {
      mergedLead[key] = cleaned;
      changed = true;
    }
  }
  // Keep legacy aliases in sync for existing prompt/UI fallbacks.
  if (mergedLead.full_name && mergedLead.name !== mergedLead.full_name) { mergedLead.name = mergedLead.full_name; changed = true; }
  if (mergedLead.property_address && mergedLead.address !== mergedLead.property_address) { mergedLead.address = mergedLead.property_address; changed = true; }
  if (mergedLead.preferred_start_date && mergedLead.start_date !== mergedLead.preferred_start_date) { mergedLead.start_date = mergedLead.preferred_start_date; changed = true; }

  const projectedContact = { ...contact, lead_data: mergedLead };
  if (mergedLead.full_name) projectedContact.name = mergedLead.full_name;
  if (mergedLead.email) projectedContact.email = mergedLead.email;
  if (mergedLead.project_type) projectedContact.service_interest = mergedLead.project_type;
  const knownFields = getKnownLeadFields(projectedContact);
  const complete = allRequiredLeadFieldsPresent(knownFields);

  const updates: Record<string, any> = {};
  if (changed) updates.lead_data = mergedLead;
  if (mergedLead.full_name && contact?.name !== mergedLead.full_name) updates.name = mergedLead.full_name;
  if (mergedLead.email && contact?.email !== mergedLead.email) updates.email = mergedLead.email;
  if (mergedLead.project_type && contact?.service_interest !== mergedLead.project_type) updates.service_interest = mergedLead.project_type;
  if (complete) {
    updates.qualification = "qualified";
    updates.lead_score = Math.max(Number(contact?.lead_score ?? 0), Number(q?.lead_score ?? 0), 80);
  }

  if (Object.keys(updates).length) {
    await supabaseAdmin.from("contacts").update(updates as any).eq("id", contactId);
    await supabaseAdmin.from("lead_activities").insert({
      owner_id: ownerId,
      contact_id: contactId,
      activity_type: complete ? "lead_qualified" : "lead_fields_captured",
      description: complete ? "Lead qualified after all required fields were captured" : "Captured lead fields from WhatsApp conversation",
      metadata: { extracted: ex, lead_data: mergedLead, complete },
    });
  }
  if (complete) {
    // Auto-generate proposal + advance stage to proposal_sent.
    try { await onLeadQualified(ownerId, contactId); } catch (e) {
      console.error("[crm-automation] onLeadQualified failed", e);
    }
  }
  if (q?.summary) {
    await supabaseAdmin.from("conversations").update({
      ai_summary: String(q.summary).slice(0, 600),
      urgency: q.urgency ?? null,
      buying_intent: q.intent ?? null,
      ai_priority: (Number(q.lead_score) || 0) + (q.urgency === "high" ? 30 : q.urgency === "medium" ? 15 : 0) + (q.is_hot_lead ? 25 : 0),
      ai_analyzed_at: new Date().toISOString(),
    } as any).eq("id", convoId);
  }
  return { knownFields, complete, changed: Object.keys(updates).length > 0, leadData: mergedLead };
}

/** Synthesize a voice-note reply when workspace settings allow and the user spoke. */
async function maybeSynthesizeVoiceReply(opts: {
  ownerId: string; convoId: string; replyText: string; lastInboundWasAudio: boolean;
}): Promise<{ url: string; mime: string } | null> {
  const { ownerId, convoId, replyText, lastInboundWasAudio } = opts;
  try {
    const { data: vs } = await supabaseAdmin.from("workspace_voice_settings" as any)
      .select("voice_enabled, tts_enabled, tts_model, voice_name, whatsapp_voice_reply, auto_play_responses, voice_reply_for_text")
      .eq("owner_id", ownerId).maybeSingle();
    const v: any = vs;
    // Modality: voice-in → voice-out always. Text-in → voice only if
    // workspace toggle `voice_reply_for_text` is ON.
    const wantVoice = lastInboundWasAudio || v?.voice_reply_for_text === true;
    if (!wantVoice) return null;
    const enabled = v?.voice_enabled !== false && v?.tts_enabled !== false;
    if (!enabled) return null;
    await log(ownerId, "info", "ai", `TTS_STARTED (${replyText.length} chars)`, { voice: v?.voice_name || "alloy" });
    const { synthesizeSpeech, uploadVoiceNote } = await import("./voice-ai.server");
    // WhatsApp native voice-note codec is OGG/Opus — MP3 sometimes gets dropped silently by carriers.
    const tts = await synthesizeSpeech({ text: replyText, voice: v?.voice_name || "alloy", model: v?.tts_model, format: "opus" });
    await log(ownerId, "info", "ai", `TTS_COMPLETED`, { mime: tts.mime, b64_size: tts.base64.length });
    const up = await uploadVoiceNote({ ownerId, conversationId: convoId, base64: tts.base64, mime: "audio/ogg" });
    await log(ownerId, "info", "ai", `AUDIO_FILE_CREATED / AUDIO_UPLOADED`, { mime: up.mime, path: up.path });
    return { url: up.url, mime: up.mime };
  } catch (e) {
    await log(ownerId, "warn", "ai", `Voice synthesis failed — falling back to text: ${(e as Error).message}`);
    return null;
  }
}

/** Persist an outbound AI reply + send it via the active provider (voice when applicable). */
async function sendAndPersistReply(opts: {
  replyText: string; convoId: string; ownerId: string; contactId: string;
  provider: Provider; phone: string; settings: any; lastInboundWasAudio?: boolean;
}) {
  const { replyText, convoId, ownerId, contactId, provider, phone, settings, lastInboundWasAudio } = opts;
  await new Promise((r) => setTimeout(r, Math.min(typingDelayMs(replyText), 1500)));

  const voiceReply = await maybeSynthesizeVoiceReply({
    ownerId, convoId, replyText, lastInboundWasAudio: !!lastInboundWasAudio,
  });

  await supabaseAdmin.from("messages").insert({
    conversation_id: convoId, owner_id: ownerId, direction: "outbound", sender: "ai",
    type: voiceReply ? "audio" : "text",
    content: replyText,
    transcription: voiceReply ? replyText : null,
    media_url: voiceReply?.url ?? null,
    status: "sent",
  } as any);
  await supabaseAdmin.from("conversations").update({
    last_message_at: new Date().toISOString(),
    last_message_preview: (voiceReply ? "🎤 " : "") + replyText.slice(0, 120),
  }).eq("id", convoId);
  await supabaseAdmin.from("contacts").update({
    followup_stage: "1h",
    next_followup_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    last_followup_at: null,
  }).eq("id", contactId);
  try { await onContactedFirstReply(contactId); } catch {}

  if (provider === "connector") {
    const { sendConnectorWhatsApp, sendConnectorWhatsAppAudio } = await import("./whatsapp-connector.server");
    const r = voiceReply
      ? await sendConnectorWhatsAppAudio({ to: phone, audioUrl: voiceReply.url, connKey: settings.connector_api_key })
      : await sendConnectorWhatsApp({ to: phone, body: replyText, connKey: settings.connector_api_key });
    if (!r.ok) await log(ownerId, "error", "connector", `Send failed: ${r.error}`, { to: phone });
    else await log(ownerId, "info", "connector", `📤 Sent reply (${r.id})`, { to: phone, voice: !!voiceReply });
  } else if (provider === "twilio") {
    const sid = settings.twilio_wa_account_sid || settings.twilio_account_sid;
    const token = settings.twilio_wa_auth_token || settings.twilio_auth_token;
    const fromRaw = settings.twilio_wa_phone_number || settings.twilio_phone_number;
    if (sid && token && fromRaw) {
      const fromNumber = fromRaw.startsWith("whatsapp:") ? fromRaw : `whatsapp:${fromRaw}`;
      if (voiceReply) {
        const { sendTwilioWhatsAppMedia } = await import("./ai.server");
        const statusCallback = `${process.env.PUBLIC_APP_URL || "https://whatsapagent3.lovable.app"}/api/public/hooks/twilio-status`;
        const r = await sendTwilioWhatsAppMedia({ accountSid: sid, authToken: token, fromNumber, to: phone, mediaUrl: voiceReply.url, statusCallback });
        if (!r.ok) await log(ownerId, "error", "twilio", `WHATSAPP_AUDIO_FAILED: ${r.error}`, { From: fromNumber, mediaUrl: voiceReply.url });
        else await log(ownerId, "info", "twilio", `WHATSAPP_AUDIO_SENT (SID: ${r.sid})`, { to: phone, From: fromNumber, mediaUrl: voiceReply.url });
      } else {
        const r = await sendTwilioWhatsApp({ accountSid: sid, authToken: token, fromNumber, to: phone, body: replyText });
        if (!r.ok) await log(ownerId, "error", "twilio", `Send failed: ${r.error}`, { From: fromNumber });
        else await log(ownerId, "info", "twilio", `📤 Sent reply (SID: ${r.sid})`, { to: phone, From: fromNumber });
      }
    } else {
      await log(ownerId, "warn", "twilio", "Twilio WhatsApp credentials missing — reply only in inbox");
    }
  } else if (settings.meta_access_token && settings.meta_phone_number_id) {
    if (voiceReply) {
      const { sendMetaWhatsAppAudio } = await import("./ai.server");
      const r = await sendMetaWhatsAppAudio({
        accessToken: settings.meta_access_token, phoneNumberId: settings.meta_phone_number_id,
        to: phone, audioUrl: voiceReply.url,
      });
      if (!r.ok) await log(ownerId, "error", "meta", `WHATSAPP_AUDIO_FAILED: ${r.error}`);
      else await log(ownerId, "info", "meta", `WHATSAPP_AUDIO_SENT (${r.id})`, { to: phone });
    } else {
      const r = await sendMetaWhatsApp({
        accessToken: settings.meta_access_token, phoneNumberId: settings.meta_phone_number_id,
        to: phone, body: replyText,
      });
      if (!r.ok) await log(ownerId, "error", "meta", `Send failed: ${r.error}`);
      else await log(ownerId, "info", "meta", `📤 Sent reply (${r.id})`, { to: phone });
    }
  } else {
    await log(ownerId, "warn", "meta", "Meta credentials missing — reply only in inbox");
  }
}

export type EnqueueArgs = {
  provider: Provider;
  settings: any;
  fromPhone: string;
  body: string;
  mediaUrl?: string;
  mediaType?: string;
  providerMessageId?: string;
};

/** Public entrypoint — call once per incoming webhook message. */
export async function enqueueInbound(args: EnqueueArgs) {
  const { settings, fromPhone, body, mediaUrl: incomingMediaUrl, mediaType, provider, providerMessageId } = args;
  const ownerId = settings.owner_id;
  const phone = fromPhone.replace("whatsapp:", "");

  const contact = await getOrCreateContact(ownerId, phone);
  if (!contact?.id) { await log(ownerId, "error", provider, "Pipeline error: contact missing/null", { phone }); return; }
  const convo = await getOrCreateConversation(ownerId, contact.id);
  if (!convo?.id) { await log(ownerId, "error", provider, "Pipeline error: conversation missing/null", { contactId: contact.id }); return; }

  let content = body || "";
  let type = "text";
  let mediaUrl: string | undefined = incomingMediaUrl;
  if (mediaUrl && mediaType?.startsWith("image")) {
    type = "image";
    try { content = await analyzeImage(mediaUrl, "Describe this WhatsApp image and any visible text."); }
    catch { content = body || "[image received]"; }
  } else if (mediaUrl) {
    type = mediaType?.includes("audio") ? "audio" : "document";
    content = body || `[${type} received]`;
    if (type === "audio") {
      await log(ownerId, "info", provider, "VOICE_RECEIVED — 🎙️ Voice note received, starting STT", { mediaUrl: mediaUrl.slice(0, 120), mediaType });
      let savedAudioUrl: string | null = null;
      let sttError: string | null = null;
      try {
        const { data: vs } = await supabaseAdmin.from("workspace_voice_settings" as any)
          .select("voice_enabled, stt_enabled, stt_model, voice_language")
          .eq("owner_id", ownerId).maybeSingle();
        const v: any = vs;
        if (v && (v.voice_enabled === false || v.stt_enabled === false)) {
          await log(ownerId, "info", provider, "STT skipped — voice/stt disabled for workspace");
        } else {
          let sttLang: string | undefined =
            v?.voice_language && v.voice_language !== "auto" ? v.voice_language : undefined;
          // Smart bilingual: no sticky hint — let STT auto-detect the voice language first.

          // ---- Twilio media auth: prefer WA-prefixed creds (the account that owns the WA sender),
          //      then fall back to plain creds. Empty creds → 401 from Twilio media URL.
          // Meta Cloud media URLs require the access token too.
          let authHeader: string | undefined =
            provider === "meta" && (settings as any).meta_access_token ? `Bearer ${(settings as any).meta_access_token}` : undefined;
          if (provider === "twilio") {
            const sid = (settings as any).twilio_wa_account_sid || (settings as any).twilio_account_sid;
            const tok = (settings as any).twilio_wa_auth_token  || (settings as any).twilio_auth_token;
            if (sid && tok) {
              authHeader = "Basic " + btoa(`${sid}:${tok}`);
            } else {
              await log(ownerId, "warn", "twilio", "Twilio media auth missing — STT will likely 401", {
                hasSid: !!sid, hasToken: !!tok,
              });
            }
          }

          // ---- Download audio (with auth) so we can: (a) save bytes for fallback, (b) log size/format, (c) STT
          const dlHeaders: Record<string, string> = {};
          if (authHeader) dlHeaders.Authorization = authHeader;
          const dl = await fetch(mediaUrl, { headers: dlHeaders, redirect: "follow" });
          if (!dl.ok) throw new Error(`media download failed ${dl.status} ${dl.statusText}`);
          const dlMime = dl.headers.get("content-type") || mediaType || "audio/ogg";
          const audioBytes = new Uint8Array(await dl.arrayBuffer());
          await log(ownerId, "info", provider, "📥 Audio downloaded", {
            size: audioBytes.byteLength, mime: dlMime, sttHintLanguage: sttLang || "auto",
          });

          // ---- Always persist the original audio so we never lose it, even if STT fails.
          try {
            const ext = dlMime.includes("mp4") ? "mp4" : dlMime.includes("mpeg") ? "mp3" : dlMime.includes("wav") ? "wav" : dlMime.includes("webm") ? "webm" : "ogg";
            const path = `${ownerId}/${convo.id}/in-${crypto.randomUUID()}.${ext}`;
            const up = await supabaseAdmin.storage.from("voice-notes").upload(path, audioBytes, {
              contentType: dlMime, upsert: false,
            });
            if (up.error) throw new Error(up.error.message);
            const signed = await supabaseAdmin.storage.from("voice-notes")
              .createSignedUrl(path, 60 * 60 * 24 * 30);
            savedAudioUrl = signed.data?.signedUrl || null;
          } catch (e) {
            await log(ownerId, "warn", provider, `Audio archive failed: ${(e as Error).message}`);
          }

          // ---- Transcribe
          const { transcribeAudio } = await import("./voice-ai.server");
          try {
            let tr = await transcribeAudio({
              bytes: audioBytes, mime: dlMime, model: v?.stt_model, language: sttLang,
            });
            // ROOT CAUSE FIX: auto-detect STT writes Karachi Memoni in GUJARATI script
            // (it sounds Gujarati to the model). The Gujarati transcript was then passed to the
            // AI, which replied in Gujarati. Re-transcribe such audio in Roman letters with a
            // Pakistani/Memoni hint; if STT still insists on Gujarati script, the dialect
            // classifier maps it to Memoni (never Gujarati) for Pakistani customers.
            if (!sttLang && tr.text) {
              const { detectLanguage: dl1, romanUrduScore } = await import("@/lib/language-detector.server");
              const { scoreText, STT_ROMAN_PROMPT } = await import("@/lib/dialect-classifier.server");
              const first = dl1(tr.text);
              const firstDialect = scoreText(tr.text, { phone, prior: ((convo as any).dialect as any) ?? null });
              const regionalLatin = first.script === "latin" && !!firstDialect &&
                ["english", "mixed_urdu_english", "memoni", "mixed_memoni_urdu", "mixed_memoni_english", "sindhi", "punjabi", "pashto", "balochi"].includes(firstDialect.dialect) && firstDialect.strong;
              // ^ English speech is never forced through the Urdu re-transcription (it got translated into Urdu).
              if (first.script === "gujarati") {
                try {
                  const trR = await transcribeAudio({ bytes: audioBytes, mime: dlMime, model: v?.stt_model, prompt: STT_ROMAN_PROMPT });
                  if (trR.text && dl1(trR.text).script === "latin") {
                    tr = trR;
                    await log(ownerId, "info", provider, "🌐 Gujarati-script transcript re-transcribed in Roman letters (Memoni context)");
                  }
                } catch {}
              } else if (!regionalLatin) {
                // Urdu speech often comes back in Devanagari or garbled Latin — retry with an Urdu hint.
                // Skipped for Roman Memoni/Sindhi/Punjabi etc. so dialects are not flattened into Urdu.
                const latinSuspect = first.script === "latin" &&
                  (first.code === "ur" || romanUrduScore(tr.text) > 0 || first.confidence < 0.75);
                if (first.code === "hi" || first.script === "devanagari" || latinSuspect) {
                  try {
                    const tr2 = await transcribeAudio({ bytes: audioBytes, mime: dlMime, model: v?.stt_model, language: "ur" });
                    const second = tr2.text ? dl1(tr2.text) : null;
                    if (second && second.script === "arabic" && second.code === "ur") {
                      tr = tr2;
                      await log(ownerId, "info", provider, `🌐 Re-transcribed as Urdu (first pass: ${first.code}/${first.script}, conf=${first.confidence.toFixed(2)})`);
                    }
                  } catch {}
                }
              }
            }
            await log(ownerId, "info", provider, "TRANSCRIPT_CREATED — 📝 Transcript generated", {
              chars: (tr.text || "").length, preview: (tr.text || "").slice(0, 160),
            });
            if (tr.text) {
              content = tr.text;
              try {
                const { detectLanguage, shouldUpdateConversationLanguage } = await import("@/lib/language-detector.server");
                const lr = detectLanguage(tr.text);
                const { data: c2 } = await supabaseAdmin.from("conversations")
                  .select("language, language_confidence").eq("id", convo.id).maybeSingle();
                // Voice note language always wins for ur/en (bilingual switch).
                const voiceSwitch = (lr.code === "ur" || lr.code === "en") && lr.confidence >= 0.5;
                if (voiceSwitch || shouldUpdateConversationLanguage(
                  { language: (c2 as any)?.language, language_confidence: (c2 as any)?.language_confidence },
                  lr, tr.text.length,
                )) {
                  await supabaseAdmin.from("conversations").update({
                    language: lr.code, language_confidence: lr.confidence, language_script: lr.script,
                  } as any).eq("id", convo.id);
                  await log(ownerId, "info", "ai", `LANGUAGE_DETECTED — 🌐 Voice transcript → ${lr.name} (${lr.code}/${lr.script}, conf=${lr.confidence.toFixed(2)})`);
                  if (convo.contact_id) {
                    await supabaseAdmin.from("contacts").update({
                      conversation_language: lr.code,
                      conversation_language_script: lr.script,
                      conversation_language_confidence: lr.confidence,
                      preferred_language: lr.code,
                      last_detected_language: lr.code,
                    } as any).eq("id", convo.contact_id);
                    await log(ownerId, "info", "ai", `LANGUAGE_SAVED — 💾 Contact preferred_language → ${lr.code}/${lr.script} (voice)`, { contact_id: convo.contact_id, preferred_language: lr.code });
                  }
                }
              } catch {}
            }
          } catch (e) {
            sttError = (e as Error).message;
            throw e;
          }
        }
      } catch (e) {
        sttError = sttError ?? (e as Error).message;
        await log(ownerId, "error", provider, `❌ STT failed: ${sttError}`, {
          mediaUrl: mediaUrl.slice(0, 120), saved_audio: savedAudioUrl || null,
        });
        // Notify admin + keep conversation moving (graceful fallback)
        try {
          const { emitNotification } = await import("@/lib/notifications.server");
          await emitNotification({
            ownerId, type: "system",
            title: "🎤 Voice note couldn't be transcribed",
            body: `STT failure on inbound voice from ${phone}: ${sttError}`,
            link: `/inbox?c=${convo.id}`,
            metadata: { conversation_id: convo.id, mediaUrl, saved_audio: savedAudioUrl, error: sttError },
          });
        } catch {}
        content = "[voice note received — transcription unavailable]";
      }
      // Always attach the archived audio URL so the inbox can play it
      if (savedAudioUrl) mediaUrl = savedAudioUrl;
    }
  }




  // Persist inbound (idempotent via provider_message_id unique index)
  const { error: insertErr } = await supabaseAdmin.from("messages").insert({
    conversation_id: convo.id, owner_id: ownerId, direction: "inbound", sender: "contact",
    type, content, media_url: mediaUrl ?? null, status: "delivered",
    provider_message_id: providerMessageId ?? null,
    transcription: type === "audio" ? content : null,
  } as any);
  let duplicateInbound = false;
  if (insertErr) {
    if ((insertErr as any).code === "23505") {
      duplicateInbound = true;
      // A retried delivery must NOT be dropped blindly: if the original delivery
      // died before the AI answered, this retry is the recovery chance.
      const { data: c0 } = await supabaseAdmin.from("conversations")
        .select("last_ai_processed_at").eq("id", convo.id).maybeSingle();
      const since = (c0 as any)?.last_ai_processed_at ?? "1970-01-01T00:00:00Z";
      const { count: unanswered } = await supabaseAdmin.from("messages")
        .select("id", { count: "exact", head: true })
        .eq("conversation_id", convo.id).eq("direction", "inbound").gt("created_at", since);
      if (!unanswered) {
        await log(ownerId, "info", provider, `↩️ Duplicate webhook ignored (already answered)`, { providerMessageId });
        return;
      }
      await log(ownerId, "warn", provider, `↩️ Duplicate webhook — ${unanswered} unanswered inbound, re-queueing AI reply`, { providerMessageId });
    } else {
      throw insertErr;
    }
  }

  if (duplicateInbound) {
    await supabaseAdmin.from("conversations")
      .update({ ai_debounce_until: new Date(Date.now() + DEBOUNCE_MS).toISOString() })
      .eq("id", convo.id);
  } else {
    await supabaseAdmin.from("conversations").update({
      last_message_at: new Date().toISOString(),
      last_message_preview: content.slice(0, 120),
      unread_count: (convo.unread_count ?? 0) + 1,
      ai_debounce_until: new Date(Date.now() + DEBOUNCE_MS).toISOString(),
    }).eq("id", convo.id);
    // Pause follow-up automation as soon as the lead replies
    await supabaseAdmin.from("contacts")
      .update({ followup_stage: "none", next_followup_at: null })
      .eq("id", contact.id);
    await log(ownerId, "info", provider, `📥 Inbound from ${phone}`, { preview: content.slice(0, 120), queued: true });
  }

  if (convo.mode !== "ai") {
    await log(ownerId, "info", "queue", `Conversation in ${convo.mode} mode — not invoking AI`);
    return;
  }

  // Enqueue a persistent job (one active job per conversation max).
  const { data: existingJob } = await supabaseAdmin.from("ai_jobs")
    .select("id").eq("conversation_id", convo.id)
    .in("status", ["queued", "processing"]).maybeSingle();
  const nextRun = new Date(Date.now() + DEBOUNCE_MS).toISOString();
  let jobId = existingJob?.id as string | undefined;
  if (!jobId) {
    const { data: inserted } = await supabaseAdmin.from("ai_jobs").insert({
      owner_id: ownerId, conversation_id: convo.id, provider, next_run_at: nextRun,
    }).select("id").maybeSingle();
    jobId = inserted?.id;
  } else {
    await supabaseAdmin.from("ai_jobs")
      .update({ status: "queued", next_run_at: nextRun }).eq("id", jobId);
  }

  // Short retry on a busy lock so a burst doesn't wait for the next cron tick.
  let acquired = await tryAcquireLock(convo.id);
  if (!acquired) {
    await new Promise((r) => setTimeout(r, DEBOUNCE_MS));
    acquired = await tryAcquireLock(convo.id);
  }
  if (!acquired) {
    await log(ownerId, "info", "queue", `🔒 Locked — message queued (job persisted)`, { phone });
    return;
  }

  try {
    await drainConversation({ convoId: convo.id, contactId: contact.id, ownerId, settings, provider, phone });
    await finalizeJob(jobId, convo.id, ownerId);
  } catch (e) {
    const msg = (e as Error).message;
    await log(ownerId, "error", "queue", `Drain error: ${msg}`);
    await supabaseAdmin.from("ai_jobs")
      .update({ status: "queued", last_error: msg, next_run_at: new Date(Date.now() + 5000).toISOString() })
      .eq("conversation_id", convo.id).in("status", ["queued", "processing"]);
  } finally {
    await releaseLock(convo.id);
  }
}

/**
 * Close a job only when nothing is left unanswered. If new inbound arrived while
 * the drain was running, keep the job queued so the next tick picks it up.
 */
async function finalizeJob(jobId: string | undefined, convoId: string, ownerId: string) {
  const { data: c } = await supabaseAdmin.from("conversations")
    .select("last_ai_processed_at, mode").eq("id", convoId).maybeSingle();
  const since = (c as any)?.last_ai_processed_at ?? "1970-01-01T00:00:00Z";
  const { count } = await supabaseAdmin.from("messages")
    .select("id", { count: "exact", head: true })
    .eq("conversation_id", convoId).eq("direction", "inbound").gt("created_at", since);

  if (count && (c as any)?.mode === "ai") {
    await log(ownerId, "info", "queue", `↻ ${count} message(s) arrived during drain — job stays queued`);
    await supabaseAdmin.from("ai_jobs").update({
      status: "queued", locked_until: null,
      next_run_at: new Date(Date.now() + DEBOUNCE_MS).toISOString(),
    }).eq("conversation_id", convoId).in("status", ["queued", "processing"]);
    return;
  }
  const q = supabaseAdmin.from("ai_jobs").update({ status: "done", locked_until: null, last_error: null });
  if (jobId) await q.eq("id", jobId);
  else await q.eq("conversation_id", convoId).in("status", ["queued", "processing"]);
}

/** Recovery loop — picks up stuck/failed jobs (called by cron). */
export async function processDueJobs(limit = 10) {
  const nowIso = new Date().toISOString();
  const { data: jobs } = await supabaseAdmin.from("ai_jobs").select("*")
    .in("status", ["queued", "processing"])
    .lte("next_run_at", nowIso)
    .or(`locked_until.is.null,locked_until.lt.${nowIso}`)
    .order("next_run_at", { ascending: true }).limit(limit);

  const results: any[] = [];
  for (const job of jobs ?? []) {
    const lockUntil = new Date(Date.now() + LOCK_TTL_MS).toISOString();
    const { data: claimed } = await supabaseAdmin.from("ai_jobs")
      .update({ status: "processing", locked_until: lockUntil, attempts: job.attempts + 1 })
      .eq("id", job.id)
      .or(`locked_until.is.null,locked_until.lt.${nowIso}`)
      .select("id");
    if (!claimed || claimed.length === 0) continue;

    const { data: convo } = await supabaseAdmin.from("conversations").select("*").eq("id", job.conversation_id).maybeSingle();
    const { data: settings } = await supabaseAdmin.from("whatsapp_settings").select("*").eq("owner_id", job.owner_id).maybeSingle();
    if (!convo || !settings) {
      await supabaseAdmin.from("ai_jobs").update({ status: "failed", last_error: "missing convo/settings", locked_until: null }).eq("id", job.id);
      continue;
    }
    const { data: contact } = await supabaseAdmin.from("contacts").select("*").eq("id", convo.contact_id).maybeSingle();
    if (!contact) {
      await supabaseAdmin.from("ai_jobs").update({ status: "failed", last_error: "missing contact", locked_until: null }).eq("id", job.id);
      continue;
    }

    let lockOk = await tryAcquireLock(convo.id);
    if (!lockOk) {
      await new Promise((r) => setTimeout(r, DEBOUNCE_MS));
      lockOk = await tryAcquireLock(convo.id);
    }
    if (!lockOk) {
      await supabaseAdmin.from("ai_jobs").update({
        status: "queued", locked_until: null,
        next_run_at: new Date(Date.now() + 5000).toISOString(),
      }).eq("id", job.id);
      continue;
    }
    try {
      await drainConversation({
        convoId: convo.id, contactId: contact.id, ownerId: job.owner_id,
        settings, provider: job.provider as Provider, phone: contact.phone,
      });
      await finalizeJob(job.id, convo.id, job.owner_id);
      results.push({ id: job.id, ok: true });
    } catch (e) {
      const msg = (e as Error).message;
      const failed = job.attempts + 1 >= job.max_attempts;
      const backoff = Math.min(60_000, 2000 * Math.pow(2, job.attempts));
      await supabaseAdmin.from("ai_jobs").update({
        status: failed ? "failed" : "queued", locked_until: null, last_error: msg,
        next_run_at: new Date(Date.now() + backoff).toISOString(),
      }).eq("id", job.id);
      await log(job.owner_id, failed ? "error" : "warn", "queue", `Job ${job.id} ${failed ? "failed" : "retry"}: ${msg}`);
      results.push({ id: job.id, ok: false, error: msg });
    } finally {
      await releaseLock(convo.id);
    }
  }
  return { picked: jobs?.length ?? 0, results };
}

async function drainConversation(ctx: {
  convoId: string; contactId: string; ownerId: string; settings: any; provider: Provider; phone: string;
}) {
  const { convoId, contactId, ownerId, settings, provider, phone } = ctx;

  for (let loop = 0; loop < MAX_DRAIN_LOOPS; loop++) {
    // 1. Debounce wait — sleep until ai_debounce_until passes, refreshing if new messages bump it.
    for (let waits = 0; waits < 6; waits++) {
      const { data: c } = await supabaseAdmin.from("conversations")
        .select("ai_debounce_until, mode, last_ai_processed_at").eq("id", convoId).maybeSingle();
      if (!c) return;
      if (c.mode !== "ai") { await log(ownerId, "info", "queue", `Mode flipped to ${c.mode} — stopping drain`); return; }
      const wait = c.ai_debounce_until ? new Date(c.ai_debounce_until).getTime() - Date.now() : 0;
      if (wait <= 0) break;
      await log(ownerId, "info", "queue", `⏱️ Debouncing ${wait}ms before processing`);
      await new Promise((r) => setTimeout(r, Math.min(wait, DEBOUNCE_MS)));
    }

    // 2. Fetch unprocessed inbound messages since last AI turn
    const { data: convo } = await supabaseAdmin.from("conversations").select("*").eq("id", convoId).single();
    if (!convo) return;
    const sinceIso = convo.last_ai_processed_at ?? "1970-01-01T00:00:00Z";
    const { data: pending } = await supabaseAdmin.from("messages")
      .select("id, content, transcription, type, created_at")
      .eq("conversation_id", convoId).eq("direction", "inbound")
      .gt("created_at", sinceIso).order("created_at", { ascending: true });

    if (!pending || pending.length === 0) {
      if (loop === 0) await log(ownerId, "info", "queue", "No pending inbound — drain idle");
      return;
    }

    const mergedPreview = pending
      .map((m) => m.transcription ? `[voice] ${m.transcription}` : (m.content ?? ""))
      .filter(Boolean).join(" | ");
    // Clean text for language detection (drops the "[voice]" marker so it doesn't bias to English).
    const cleanedForLang = pending
      .map((m) => (m.transcription || m.content || "").toString())
      .filter(Boolean).join(" | ");
    const lastInboundType = pending[pending.length - 1]?.type || "text";
    const lastInboundWasAudio = lastInboundType === "audio";
    if (pending.length > 1) {
      await log(ownerId, "info", "queue", `🧩 Merged ${pending.length} rapid messages`, { merged: mergedPreview.slice(0, 240) });
    }

    // ---- Language detection (sticky per-conversation) ----
    const { detectLanguage, shouldUpdateConversationLanguage } = await import("@/lib/language-detector.server");
    // Per-message detection: the reply language follows the LATEST message (audio or text),
    // not the whole merged batch or older history. Fall back to the batch only if it's too short.
    const latestMsg = pending[pending.length - 1];
    const latestText = (latestMsg?.transcription || latestMsg?.content || "").toString();
    const latestLang = detectLanguage(latestText);
    const langResult = latestLang.code !== "und" && latestLang.confidence >= 0.5 ? latestLang : detectLanguage(cleanedForLang);
    if (((langResult.code === "ur" || langResult.code === "en") && langResult.confidence >= 0.5) || shouldUpdateConversationLanguage(
      { language: (convo as any).language, language_confidence: (convo as any).language_confidence },
      langResult,
      cleanedForLang.length,
    )) {
      await supabaseAdmin.from("conversations").update({
        language: langResult.code,
        language_confidence: langResult.confidence,
        language_script: langResult.script,
      } as any).eq("id", convoId);
      (convo as any).language = langResult.code;
      (convo as any).language_confidence = langResult.confidence;
      (convo as any).language_script = langResult.script;
      await log(ownerId, "info", "ai", `LANGUAGE_DETECTED — 🌐 ${langResult.name} (${langResult.code}/${langResult.script}, conf=${langResult.confidence.toFixed(2)})`, { preview: cleanedForLang.slice(0, 120) });
      if (convo.contact_id) {
        await supabaseAdmin.from("contacts").update({
          conversation_language: langResult.code,
          conversation_language_script: langResult.script,
          conversation_language_confidence: langResult.confidence,
          preferred_language: langResult.code,
          last_detected_language: langResult.code,
        } as any).eq("id", convo.contact_id);
        await log(ownerId, "info", "ai", `LANGUAGE_SAVED — 💾 Contact preferred_language → ${langResult.code}/${langResult.script}`, { contact_id: convo.contact_id, preferred_language: langResult.code });
      }
    }


    // Mark as processed BEFORE calling AI so any new messages arriving during
    // the call will be picked up on the next loop iteration.
    const latestTs = pending[pending.length - 1].created_at;
    await supabaseAdmin.from("conversations").update({ last_ai_processed_at: latestTs }).eq("id", convoId);

    // 3. Build full history (last 50 msgs, chronological) + persisted memory.
    // Fetch DESC + reverse so we keep the most recent 50 even on long convos.
    const { data: histDesc } = await supabaseAdmin.from("messages")
      .select("direction, content, transcription").eq("conversation_id", convoId)
      .order("created_at", { ascending: false }).limit(50);
    const hist = (histDesc ?? []).slice().reverse();

    const convoMsgs = toChatHistory(hist);

    // ---- Pakistani language/dialect classification (per conversation, per tenant) ----
    const STT_FAILED = "[voice note received — transcription unavailable]";
    const { classifyDialect, shouldStoreDialect, dialectInstruction, resendVoiceMessage, DIALECT_LABELS } =
      await import("@/lib/dialect-classifier.server");
    // Classify the LATEST message on its own; earlier batch messages count as history only.
    const latestOnly = pending.slice(-1);
    const voiceParts = latestOnly.filter((m) => m.type === "audio" && m.transcription && m.transcription !== STT_FAILED).map((m) => m.transcription as string);
    const textParts = latestOnly.filter((m) => m.type !== "audio" && m.content).map((m) => m.content as string);
    const inboundHist = hist.filter((h: any) => h.direction === "inbound").map((h: any) => (h.transcription || h.content || "").toString())
      .filter((s: string) => s && s !== STT_FAILED);
    const earlierInbound = inboundHist.slice(0, Math.max(0, inboundHist.length - 1));
    const prevDialect = (convo as any).dialect as string | null;
    const dialectResult = classifyDialect({
      voiceText: voiceParts.join(" "), text: textParts.join(" "), history: earlierInbound,
      prior: { dialect: prevDialect, confidence: Number((convo as any).dialect_confidence) || 0 }, phone,
    });
    try {
      const store = shouldStoreDialect({ dialect: prevDialect, confidence: (convo as any).dialect_confidence }, dialectResult);
      const now = new Date().toISOString();
      await supabaseAdmin.from("conversations").update({
        ...(store ? { dialect: dialectResult.dialect, dialect_confidence: dialectResult.confidence, dialect_source: dialectResult.source, dialect_detected_at: now } : {}),
        dialect_debug: {
          detected: dialectResult.dialect, confidence: dialectResult.confidence, source: dialectResult.source,
          script: dialectResult.script, reason: dialectResult.reason, needs_clarification: dialectResult.needsClarification,
          transcription: voiceParts.join(" | ").slice(0, 1000) || null, previous: prevDialect,
          response_language: store ? dialectResult.dialect : (prevDialect || dialectResult.dialect), at: now,
        },
      } as any).eq("id", convoId).eq("owner_id", ownerId);
      if (store && contactId) {
        await supabaseAdmin.from("contacts").update({
          customer_language: dialectResult.dialect, customer_language_confidence: dialectResult.confidence,
          customer_language_source: dialectResult.source, customer_language_detected_at: now,
        } as any).eq("id", contactId).eq("owner_id", ownerId);
      }
      await log(ownerId, "info", "ai", `DIALECT_DETECTED — 🗣️ ${DIALECT_LABELS[dialectResult.dialect]} (${Math.round(dialectResult.confidence * 100)}%, ${dialectResult.source})`, { reason: dialectResult.reason, stored: store, previous: prevDialect });
    } catch (e) {
      await log(ownerId, "warn", "ai", `Dialect save failed: ${(e as Error).message}`);
    }
    const replyDialect = shouldStoreDialect({ dialect: prevDialect, confidence: (convo as any).dialect_confidence }, dialectResult) || !prevDialect
      ? dialectResult : { ...dialectResult, dialect: prevDialect as any };

    // Voice note(s) could not be transcribed and nothing else was said → never guess; ask to resend.
    const onlyFailedVoice = pending.every((m) => m.type === "audio" && (!m.transcription || m.transcription === STT_FAILED || m.content === STT_FAILED));
    if (onlyFailedVoice) {
      const replyText = resendVoiceMessage(prevDialect);
      await log(ownerId, "info", "ai", "🎤 Transcription failed — asking customer to resend voice note", { dialect: prevDialect });
      await sendAndPersistReply({ replyText, convoId, ownerId, contactId, provider, phone, settings, lastInboundWasAudio: false });
      continue;
    }

    // Extract and persist lead memory BEFORE generating the next reply.
    let { data: contactNow } = await supabaseAdmin.from("contacts")
      .select("*").eq("id", contactId).maybeSingle();
    let leadQualification: Awaited<ReturnType<typeof qualifyLead>> = null;
    try {
      leadQualification = await qualifyLead(convoMsgs);
      if (leadQualification && contactNow) {
        const persisted = await persistLeadMemoryFromQualification({ ownerId, contactId, convoId, contact: contactNow, q: leadQualification });
        await log(ownerId, "info", "ai", `🧾 Extracted entities before reply`, {
          extracted: leadQualification.extracted, lead_state: persisted.knownFields, complete: persisted.complete,
        });
        const refreshed = await supabaseAdmin.from("contacts").select("*").eq("id", contactId).maybeSingle();
        contactNow = refreshed.data ?? contactNow;
      }
    } catch (e) {
      await log(ownerId, "warn", "ai", `Lead memory extraction failed before reply: ${(e as Error).message}`);
    }

    // Canonical field names — never re-ask once filled.
    const knownFields = getKnownLeadFields(contactNow);
    const filledKeys = Object.entries(knownFields).filter(([, v]) => v && String(v).trim()).map(([k]) => k);
    const missingKeys = LEAD_FIELD_KEYS.filter((k) => !cleanLeadValue(knownFields[k]));
    const { data: convoSummaryRow } = await supabaseAdmin.from("conversations")
      .select("ai_summary").eq("id", convoId).maybeSingle();
    const convoSummary = (convoSummaryRow as any)?.ai_summary ?? null;
    await log(ownerId, "info", "ai", `🧠 Memory loaded — known fields: [${filledKeys.join(", ") || "none"}]`, {
      lead_state: knownFields, missing_fields: missingKeys, history_len: hist.length, has_summary: !!convoSummary,
    });

    if (allRequiredLeadFieldsPresent(knownFields)) {
      // Dedup: only send the canned qualification message ONCE per conversation.
      // If we already sent it (preview starts with "Thanks — I have the details"), fall
      // through to the AI path so the model produces a fresh contextual answer.
      const { data: lastOut } = await supabaseAdmin.from("messages")
        .select("content, created_at").eq("conversation_id", convoId).eq("direction", "outbound")
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      const alreadySentQualified = !!(lastOut?.content && /Thanks — I have the details we need/.test(lastOut.content));
      if (!alreadySentQualified) {
        const { data: calReady } = await supabaseAdmin.from("calendar_settings")
          .select("booking_url").eq("owner_id", ownerId).maybeSingle();
        const bookingUrl = calReady?.booking_url || DEFAULT_BOOKING_URL;
        const replyText = bookingUrl
          ? `Thanks — I have the details we need. You’re qualified for the next step ✅\n\nPlease book a consultation here:\n${bookingUrl}`
          : `Thanks — I have the details we need. You’re qualified for the next step ✅\n\nWhat day and time works best for a quick consultation?`;
        await log(ownerId, "info", "ai", `✅ All lead fields captured — qualified${bookingUrl ? " and sending booking link" : " (no booking_url configured)"}`, { lead_state: knownFields, url: bookingUrl || null });
        await sendAndPersistReply({ replyText, convoId, ownerId, contactId, provider, phone, settings, lastInboundWasAudio });
        await supabaseAdmin.from("conversations")
          .update({ ai_lock_until: new Date(Date.now() + LOCK_TTL_MS).toISOString() }).eq("id", convoId);
        continue;
      } else {
        await log(ownerId, "info", "ai", "Lead already qualified — letting AI respond contextually instead of repeating template");
      }
    }

    // ---- BOOKING INTENT SHORT-CIRCUIT ----
    const BOOKING_REGEX = /\b(booking link|meeting link|appointment|schedule (a )?call|consultation|book (a )?(call|meeting|demo)|calendly)\b/i;
    const wantsBooking = BOOKING_REGEX.test(mergedPreview);
    if (wantsBooking) {
      // Dedup: don't repeat the booking link if it was just sent.
      const { data: lastOut2 } = await supabaseAdmin.from("messages")
        .select("content").eq("conversation_id", convoId).eq("direction", "outbound")
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      const alreadyOfferedBooking = !!(lastOut2?.content && /(pick a time that works|book a consultation)/i.test(lastOut2.content));
      if (!alreadyOfferedBooking) {
        const { data: calEarly } = await supabaseAdmin.from("calendar_settings")
          .select("booking_url").eq("owner_id", ownerId).maybeSingle();
        const bookingUrl = calEarly?.booking_url || DEFAULT_BOOKING_URL;
        const replyText = bookingUrl
          ? `Sure — you can pick a time that works for you here:\n${bookingUrl}\n\nLooking forward to it! 🙌`
          : `Sure — what day and time works best for you? I’ll get it on the calendar.`;
        await log(ownerId, "info", "ai", `🔗 Booking intent detected${bookingUrl ? " — returning link" : " — no booking_url configured, asking for time"}`, { url: bookingUrl || null });
        await sendAndPersistReply({ replyText, convoId, ownerId, contactId, provider, phone, settings, lastInboundWasAudio });
        await supabaseAdmin.from("conversations")
          .update({ ai_lock_until: new Date(Date.now() + LOCK_TTL_MS).toISOString() }).eq("id", convoId);
        continue;
      }
    }


    // Intent-based routing: fetch all prompts, match by keywords against latest inbound,
    // otherwise fall back to the active general prompt.
    const { data: allPrompts } = await supabaseAdmin.from("ai_prompts")
      .select("system_prompt, model, category, intent_keywords, is_active")
      .eq("owner_id", ownerId);
    const lowerMerged = mergedPreview.toLowerCase();
    let activePrompt: { system_prompt: string; model: string } | null = null;
    let matchedCategory = "general";
    for (const p of allPrompts ?? []) {
      const kws = (p.intent_keywords ?? []) as string[];
      if (kws.length && kws.some((k) => k && lowerMerged.includes(k.toLowerCase()))) {
        activePrompt = { system_prompt: p.system_prompt, model: p.model };
        matchedCategory = p.category ?? "general";
        break;
      }
    }
    if (!activePrompt) {
      const fallback = (allPrompts ?? []).find((p) => p.is_active && (p.category === "general" || !p.category))
        ?? (allPrompts ?? []).find((p) => p.is_active);
      if (fallback) activePrompt = { system_prompt: fallback.system_prompt, model: fallback.model };
    }
    await log(ownerId, "info", "ai", `🧭 Routed to prompt category: ${matchedCategory}`);
    const { data: biz } = await supabaseAdmin.from("business_profiles")
      .select("*").eq("owner_id", ownerId).maybeSingle();
    const { data: cal } = await supabaseAdmin.from("calendar_settings")
      .select("*").eq("owner_id", ownerId).maybeSingle();
    const baseSys = activePrompt?.system_prompt ?? DEFAULT_ERP_TAX_PROMPT;
    const modelOverride = activePrompt?.model || settings.ai_model;

    // ---- RAG: ALWAYS retrieve KB before generating (priority over model general knowledge) ----
    let kbBlock = "";
    let kbCount = 0;
    try {
      const kbHits = await searchKb(ownerId, mergedPreview, 8);
      kbCount = kbHits.length;
      if (kbHits.length > 0) {
        kbBlock = kbHits.map((h, i) => `[${i + 1}] (sim ${h.similarity.toFixed(2)})\n${h.content}`).join("\n\n");
        await log(ownerId, "info", "rag", `📚 Retrieved ${kbHits.length} KB chunks`, {
          top_sim: kbHits[0]?.similarity, preview: kbHits[0]?.content.slice(0, 160),
        });
      } else {
        await log(ownerId, "info", "rag", `📚 No KB matches for query`, { query: mergedPreview.slice(0, 120) });
      }
    } catch (e) {
      await log(ownerId, "warn", "rag", `KB search failed: ${(e as Error).message}`);
    }

    // ---- Build prompt in strict priority order ----
    // 1) SYSTEM RULES  2) AGENT PROMPT (+ business)  3) CONTACT RECORD
    // 4) CONVERSATION SUMMARY  5) KNOWLEDGE BASE  6) USER MESSAGE (in convoMsgs)
    const SYSTEM_RULES = `# SYSTEM RULES (highest priority — must be followed)
1. Follow the AGENT PROMPT below EXACTLY. Never contradict it.
2. When KNOWLEDGE BASE snippets are provided and relevant, use them as the source of truth — they override your general knowledge.
3. Use CONTACT RECORD + CONVERSATION HISTORY to avoid re-asking for any field already collected.
4. Continue qualification from the current stage. Never restart the conversation.
5. Ask for at most ONE missing field per reply. If all required fields are present, offer the booking link instead of asking more questions.
6. If AGENT PROMPT and KNOWLEDGE BASE both apply, combine them. Only fall back to general knowledge when neither covers the question.
7. Never invent prices, dates, policies, or facts that contradict the AGENT PROMPT or KNOWLEDGE BASE.`;

    const AGENT_PROMPT = buildBusinessSystemPrompt(baseSys, biz);

    let BOOKING_BLOCK = "";
    if (cal?.auto_offer && cal?.booking_url) {
      const fields = (cal.ask_for_fields || "name,email,phone,preferred_time").split(",").map((s) => s.trim()).filter(Boolean).join(", ");
      BOOKING_BLOCK = `# Booking / appointments\n- When the user wants a meeting, demo, call or appointment, offer this booking link: ${cal.booking_url} (provider: ${cal.provider}, slot ${cal.slot_minutes} min).\n- Politely collect: ${fields}.\n${cal.booking_instructions ? `- Extra instructions: ${cal.booking_instructions}\n` : ""}- Never invent times; always direct them to the link to pick a slot.`;
    }

    const knownBlock = filledKeys.length
      ? filledKeys.map((k) => `- ${k}: ${knownFields[k as keyof typeof knownFields]}`).join("\n")
      : "(none collected yet)";
    const CONTACT_RECORD = `# CONTACT RECORD (already collected — DO NOT re-ask these)
${knownBlock}

Required CRM fields: ${LEAD_FIELD_KEYS.join(", ")}
Still missing: ${missingKeys.join(", ") || "none"}`;

    const CONVERSATION_SUMMARY = convoSummary
      ? `# CONVERSATION SUMMARY SO FAR\n${convoSummary}`
      : "";

    const KNOWLEDGE_BASE = kbBlock
      ? `# KNOWLEDGE BASE (authoritative — prefer over general knowledge; do NOT mention you are reading them)\n${kbBlock}`
      : `# KNOWLEDGE BASE\n(no matching snippets — rely on AGENT PROMPT)`;

    const { languageInstruction } = await import("@/lib/language-detector.server");
    const LANGUAGE_LOCK = [
      dialectInstruction(replyDialect),
      languageInstruction((convo as any).language, (convo as any).language_script),
    ].filter(Boolean).join("\n\n");

    const sys = [SYSTEM_RULES, LANGUAGE_LOCK, "# AGENT PROMPT", AGENT_PROMPT, BOOKING_BLOCK, CONTACT_RECORD, CONVERSATION_SUMMARY, KNOWLEDGE_BASE]
      .filter((s) => s && s.trim())
      .join("\n\n---\n\n");

    const aiMessages = [{ role: "system" as const, content: sys }, ...convoMsgs];
    await log(ownerId, "info", "ai", `🧩 Prompt assembled`, {
      sys_len: sys.length, kb_chunks: kbCount, history_len: convoMsgs.length,
      filled: filledKeys, missing: missingKeys,
    });

    await log(ownerId, "info", "ai", `🤖 AI request → ${settings.ai_provider || "lovable"}/${modelOverride}`, {
      msg_count: aiMessages.length, merged_count: pending.length, preview: mergedPreview.slice(0, 200),
      system_prompt_len: sys.length, history_len: convoMsgs.length,
    });

    // 4. Call AI with timeout + silent retries (up to 3 attempts before giving up)
    let replyText = "";
    let attempts = 0;
    const MAX_AI_ATTEMPTS = 3;
    while (attempts < MAX_AI_ATTEMPTS && !replyText.trim()) {
      attempts++;
      try {
        const raw = await withAITimeout(generateAIResponse(aiMessages, {
          ai_provider: settings.ai_provider, ai_api_key: settings.ai_api_key, ai_model: modelOverride,
        }), AI_TIMEOUT_MS);
        const validated = validateAIReply(raw);
        await log(ownerId, "info", "ai", `📝 Raw AI response (attempt ${attempts})`, {
          length: typeof raw === "string" ? raw.length : 0,
          preview: (typeof raw === "string" ? raw : "").slice(0, 240),
          valid: validated.ok, reason: validated.reason,
          unwrapped: validated.unwrapped, truncated: validated.truncated,
        });
        if (validated.ok) {
          replyText = validated.text;
        } else {
          await log(ownerId, "warn", "ai", `❌ AI reply failed validation (attempt ${attempts}): ${validated.reason}`, {
            normalized_preview: validated.text.slice(0, 240),
          });
        }
      } catch (e) {
        const msg = (e as Error).message;
        await log(ownerId, attempts >= MAX_AI_ATTEMPTS ? "error" : "warn", "ai", `AI attempt ${attempts} failed: ${msg}`);
      }
      if (!replyText.trim() && attempts < MAX_AI_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, 600 * attempts));
      }
    }
    if (!replyText.trim()) {
      // Last-resort fallback: if the user looked like they wanted to book, send the link
      // instead of dropping the turn. Otherwise send a soft holding message.
      const { data: calFb } = await supabaseAdmin.from("calendar_settings")
        .select("booking_url").eq("owner_id", ownerId).maybeSingle();
      const bookingUrl = calFb?.booking_url || DEFAULT_BOOKING_URL;
      replyText = bookingUrl
        ? `Thanks for your message 🙏 Our team will get back to you shortly. If you'd like, you can also grab a quick slot here: ${bookingUrl}`
        : `Thanks for your message 🙏 Our team will get back to you shortly.`;
      await log(ownerId, "warn", "ai", `⚠️ AI empty/invalid after ${MAX_AI_ATTEMPTS} attempts — sending safe fallback reply`, { used_booking_url: bookingUrl || null });
    }

    await log(ownerId, "info", "ai", `AI_RESPONSE_CREATED — ✅ AI reply ready (${replyText.length} chars)`, { preview: replyText.slice(0, 240), lastInboundWasAudio });

    // 5. Typing delay (capped) — feels human
    await new Promise((r) => setTimeout(r, Math.min(typingDelayMs(replyText), 2000)));

    // 6. Voice vs text reply via shared helper.
    const voiceReply = await maybeSynthesizeVoiceReply({
      ownerId, convoId, replyText, lastInboundWasAudio,
    });

    // Persist outbound + update preview
    await supabaseAdmin.from("messages").insert({
      conversation_id: convoId, owner_id: ownerId, direction: "outbound", sender: "ai",
      type: voiceReply ? "audio" : "text",
      content: replyText,
      transcription: voiceReply ? replyText : null,
      media_url: voiceReply?.url ?? null,
      status: "sent",
    } as any);
    await supabaseAdmin.from("conversations").update({
      last_message_at: new Date().toISOString(),
      last_message_preview: (voiceReply ? "🎤 " : "") + replyText.slice(0, 120),
    }).eq("id", convoId);
    // Schedule first follow-up (1h) after AI reply — paused as soon as user replies
    await supabaseAdmin.from("contacts").update({
      followup_stage: "1h",
      next_followup_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      last_followup_at: null,
    }).eq("id", contactId);
    try { await onContactedFirstReply(contactId); } catch {}

    // 7. Send via provider (audio when voiceReply is set, otherwise text)
    if (provider === "connector") {
      const { sendConnectorWhatsApp, sendConnectorWhatsAppAudio } = await import("./whatsapp-connector.server");
      const r = voiceReply
        ? await sendConnectorWhatsAppAudio({ to: phone, audioUrl: voiceReply.url, connKey: settings.connector_api_key })
        : await sendConnectorWhatsApp({ to: phone, body: replyText, connKey: settings.connector_api_key });
      if (!r.ok) await log(ownerId, "error", "connector", `Send failed: ${r.error}`, { to: phone });
      else await log(ownerId, "info", "connector", `📤 Sent reply (${r.id})`, { to: phone, voice: !!voiceReply });
    } else if (provider === "twilio") {
      const sid = settings.twilio_wa_account_sid || settings.twilio_account_sid;
      const token = settings.twilio_wa_auth_token || settings.twilio_auth_token;
      const fromRaw = settings.twilio_wa_phone_number || settings.twilio_phone_number;
      if (sid && token && fromRaw) {
        const fromNumber = fromRaw.startsWith("whatsapp:") ? fromRaw : `whatsapp:${fromRaw}`;
        if (voiceReply) {
          const { sendTwilioWhatsAppMedia } = await import("./ai.server");
          const r = await sendTwilioWhatsAppMedia({
            accountSid: sid, authToken: token, fromNumber, to: phone, mediaUrl: voiceReply.url,
          });
          if (!r.ok) await log(ownerId, "error", "twilio", `WHATSAPP_AUDIO_FAILED: ${r.error}`, { From: fromNumber });
          else await log(ownerId, "info", "twilio", `WHATSAPP_AUDIO_SENT (SID: ${r.sid})`, { to: phone });
        } else {
          await log(ownerId, "info", "twilio", `📦 Twilio WA outbound payload`, {
            From: fromNumber, To: phone.startsWith("whatsapp:") ? phone : `whatsapp:${phone}`,
            bodyPreview: replyText.slice(0, 80),
          });
          const r = await sendTwilioWhatsApp({
            accountSid: sid, authToken: token, fromNumber, to: phone, body: replyText,
          });
          if (!r.ok) await log(ownerId, "error", "twilio", `Send failed: ${r.error}`, { From: fromNumber });
          else await log(ownerId, "info", "twilio", `📤 Sent reply (SID: ${r.sid})`, { to: phone, From: fromNumber });
        }
      } else {
        await log(ownerId, "warn", "twilio", "Twilio WhatsApp credentials missing — reply only in inbox");
      }
    } else {
      if (settings.meta_access_token && settings.meta_phone_number_id) {
        if (voiceReply) {
          const { sendMetaWhatsAppAudio } = await import("./ai.server");
          const r = await sendMetaWhatsAppAudio({
            accessToken: settings.meta_access_token, phoneNumberId: settings.meta_phone_number_id,
            to: phone, audioUrl: voiceReply.url,
          });
          if (!r.ok) await log(ownerId, "error", "meta", `WHATSAPP_AUDIO_FAILED: ${r.error}`);
          else await log(ownerId, "info", "meta", `WHATSAPP_AUDIO_SENT (${r.id})`, { to: phone });
        } else {
          const r = await sendMetaWhatsApp({
            accessToken: settings.meta_access_token, phoneNumberId: settings.meta_phone_number_id,
            to: phone, body: replyText,
          });
          if (!r.ok) await log(ownerId, "error", "meta", `Send failed: ${r.error}`);
          else await log(ownerId, "info", "meta", `📤 Sent reply (${r.id})`, { to: phone });
        }
      } else {
        await log(ownerId, "warn", "meta", "Meta credentials missing — reply only in inbox");
      }
    }


    // 8. Lead qualification + admin notifications (best-effort, async)
    Promise.resolve(leadQualification).then(async (q) => {
      if (!q) return;
      const { data: contact } = await supabaseAdmin.from("contacts").select("*").eq("id", contactId).single();
      if (!contact) return;
      const persisted = await persistLeadMemoryFromQualification({ ownerId, contactId, convoId, contact, q });
      const updates: Record<string, any> = {
        qualification: persisted.complete ? "qualified" : q.qualification,
        lead_stage: persisted.complete ? "qualified" : undefined,
        lead_score: persisted.complete ? Math.max(q.lead_score ?? 0, contact.lead_score ?? 0, 80) : q.lead_score,
        last_contacted_at: new Date().toISOString(),
      };
      const ex = q.extracted as any;
      const fullName = cleanLeadValue(ex.full_name ?? ex.name);
      const email = cleanLeadValue(ex.email);
      const projectType = cleanLeadValue(ex.project_type ?? q.service_interest);
      if (fullName && !contact.name) updates.name = fullName;
      if (email && !contact.email) updates.email = email;
      if (projectType && !contact.service_interest) updates.service_interest = projectType.slice(0, 80);
      await log(ownerId, "info", "ai", `🧾 Extracted entities`, { extracted: ex, lead_state: persisted.knownFields, complete: persisted.complete });
      const tags = new Set((contact.tags as string[] | null) ?? []);
      if (q.is_hot_lead) tags.add("hot");
      if (q.needs_human) tags.add("needs-human");
      if (q.urgency === "high") tags.add("urgent");
      if ((q as any).budget_concern) { tags.add("needs-review"); tags.add("budget-review"); }
      if (q.extracted.industry) tags.add(q.extracted.industry.toLowerCase().slice(0, 30));
      updates.tags = Array.from(tags);

      // Auto-advance pipeline stage based on AI qualification.
      // SAFETY: never auto-move to "lost". Only an explicit "not_interested" from the customer
      // (handled by the qualifier) can downgrade — and even then we route to follow-up for human review,
      // not Lost. Budget concerns always go to follow-up, never to Lost.
      const currentStage = (contact.lead_stage as string) || "new";
      if ((q as any).budget_concern && !persisted.complete) {
        // Force a human-in-the-loop review — keep visible in pipeline, never Lost.
        if (currentStage === "new" || currentStage === "lost") updates.lead_stage = "contacted";
        updates.next_followup_at = updates.next_followup_at ?? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      } else if (currentStage === "new" || currentStage === "contacted") {
        if (q.is_hot_lead || q.qualification === "hot" || q.qualification === "qualified") updates.lead_stage = "qualified";
        else if (q.qualification === "warm") updates.lead_stage = "contacted";
      }
      // Defensive: if anything upstream set stage to "lost" without explicit not_interested, revert.
      if (updates.lead_stage === "lost" && q.qualification !== "not_interested") {
        delete updates.lead_stage;
      }
      Object.keys(updates).forEach((k) => updates[k] === undefined && delete updates[k]);
      await supabaseAdmin.from("contacts").update(updates as any).eq("id", contactId);

      // Persist AI intelligence onto the conversation row for the inbox
      const priority =
        (q.lead_score ?? 0) +
        (q.urgency === "high" ? 30 : q.urgency === "medium" ? 15 : 0) +
        (q.is_hot_lead ? 25 : 0);
      await supabaseAdmin.from("conversations").update({
        ai_summary: q.summary?.slice(0, 600) ?? null,
        urgency: q.urgency ?? null,
        buying_intent: q.intent ?? null,
        ai_priority: priority,
        ai_analyzed_at: new Date().toISOString(),
      } as any).eq("id", convoId);

      await supabaseAdmin.from("lead_activities").insert({
        owner_id: ownerId, contact_id: contactId, activity_type: "qualification",
        description: q.summary, metadata: q as any,
      });

      // Admin notifications for meetings / hot leads
      const lastUser = mergedPreview.toLowerCase();
      const mentionsMeeting = /\b(zoom|google ?meet|meet link|teams|calendly|schedule|call|meeting|demo)\b/.test(lastUser);
      if (mentionsMeeting) {
        await log(ownerId, "warn", "admin", `📅 MEETING REQUESTED by ${phone}`, { preview: mergedPreview.slice(0, 200) });
        await emitNotification({
          ownerId, type: "appointment_booked",
          title: `Meeting requested by ${contact.name ?? phone}`,
          body: mergedPreview.slice(0, 200),
          link: `/inbox?c=${convoId}`,
          metadata: { conversation_id: convoId, contact_id: contactId },
        });
      }
      if (q.is_hot_lead) {
        await log(ownerId, "warn", "admin", `🔥 HOT LEAD: ${phone} — ${q.summary}`, q as any);
        await emitNotification({
          ownerId, type: "hot_lead",
          title: `🔥 Hot lead: ${contact.name ?? phone}`,
          body: q.summary,
          link: `/inbox?c=${convoId}`,
          metadata: { conversation_id: convoId, contact_id: contactId, lead_score: q.lead_score },
        });
      }
      if (q.needs_human) {
        // Do NOT auto-switch to human — admin must toggle manually. Just notify.
        await log(ownerId, "warn", "admin", `🙋 Suggest human review: ${phone}`, { reason: q.summary });
        await emitNotification({
          ownerId, type: "escalation",
          title: `Human review suggested: ${contact.name ?? phone}`,
          body: q.summary,
          link: `/inbox?c=${convoId}`,
          metadata: { conversation_id: convoId, contact_id: contactId },
        });
      }
      if ((q as any).budget_concern) {
        await log(ownerId, "warn", "admin", `💰 Budget review needed: ${phone}`, { budget: q.extracted?.budget, summary: q.summary });
        await emitNotification({
          ownerId, type: "escalation",
          title: `Budget review needed: ${contact.name ?? phone}`,
          body: `Stated budget may be unrealistic${q.extracted?.budget ? ` (${q.extracted.budget})` : ""}. Lead moved to follow-up for human decision — NOT marked as Lost.`,
          link: `/inbox?c=${convoId}`,
          metadata: { conversation_id: convoId, contact_id: contactId, budget: q.extracted?.budget },
        });
      }

    }).catch(() => {});

    // 9. Refresh lock TTL before next iteration (long drains)
    await supabaseAdmin.from("conversations")
      .update({ ai_lock_until: new Date(Date.now() + LOCK_TTL_MS).toISOString() }).eq("id", convoId);
    // Loop again to check if more inbound arrived during AI call
  }
  await log(ownerId, "warn", "queue", `Drain loop hit safety cap (${MAX_DRAIN_LOOPS}) — releasing`);
}
