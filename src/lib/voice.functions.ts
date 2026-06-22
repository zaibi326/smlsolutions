// Voice AI server functions — workspace-scoped.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const DEFAULTS = {
  voice_enabled: false,
  stt_enabled: true,
  tts_enabled: true,
  voice_language: "auto",
  voice_provider: "lovable",
  voice_name: "alloy",
  stt_model: "openai/gpt-4o-mini-transcribe",
  tts_model: "openai/gpt-4o-mini-tts",
  auto_play_responses: false,
  whatsapp_voice_reply: false,
  voice_reply_for_text: false,
  plan_tier: "starter",
};

export const getVoiceSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data } = await supabase
      .from("workspace_voice_settings" as any)
      .select("*")
      .eq("owner_id", userId)
      .maybeSingle();
    return (data as any) || { owner_id: userId, ...DEFAULTS };
  });

export const saveVoiceSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    voice_enabled: z.boolean().optional(),
    stt_enabled: z.boolean().optional(),
    tts_enabled: z.boolean().optional(),
    voice_language: z.string().max(10).optional(),
    voice_provider: z.string().max(30).optional(),
    voice_name: z.string().max(30).optional(),
    stt_model: z.string().max(60).optional(),
    tts_model: z.string().max(60).optional(),
    auto_play_responses: z.boolean().optional(),
    whatsapp_voice_reply: z.boolean().optional(),
    voice_reply_for_text: z.boolean().optional(),
    plan_tier: z.string().max(20).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const payload = { owner_id: userId, ...DEFAULTS, ...data };
    const { error } = await supabase
      .from("workspace_voice_settings" as any)
      .upsert(payload, { onConflict: "owner_id" });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Record an inbound voice message: transcribe + push into conversation, trigger AI reply. */
export const sendVoiceMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    conversation_id: z.string().uuid(),
    audio_base64: z.string().min(10),
    mime: z.string().max(60).default("audio/webm"),
    duration_sec: z.number().int().nonnegative().optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: settings } = await supabase
      .from("workspace_voice_settings" as any)
      .select("*").eq("owner_id", userId).maybeSingle();
    const s: any = settings || DEFAULTS;
    if (s.voice_enabled === false) throw new Error("Voice AI disabled for this workspace");
    if (s.stt_enabled === false) throw new Error("Speech-to-text disabled");

    const { data: convo } = await supabase
      .from("conversations").select("id, owner_id, mode")
      .eq("id", data.conversation_id).eq("owner_id", userId).maybeSingle();
    if (!convo) throw new Error("Conversation not found");

    // Decode base64 → bytes
    const bin = atob(data.audio_base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);

    const { transcribeAudio } = await import("./voice-ai.server");
    const { text } = await transcribeAudio({
      bytes, mime: data.mime,
      model: s.stt_model,
      language: s.voice_language && s.voice_language !== "auto" ? s.voice_language : undefined,
    });

    // Persist as outbound (human) voice — user sent through composer
    await supabase.from("messages").insert({
      conversation_id: data.conversation_id,
      owner_id: userId,
      direction: "outbound",
      sender: "human",
      type: "audio",
      content: text || "[voice note]",
      transcription: text,
      audio_duration_sec: data.duration_sec ?? null,
      status: "sent",
    } as any);
    await supabase.from("conversations").update({
      last_message_at: new Date().toISOString(),
      last_message_preview: `🎤 ${(text || "voice").slice(0, 100)}`,
    }).eq("id", data.conversation_id);
    return { ok: true, transcript: text };
  });

/** Generate TTS audio for a piece of text — returns base64 mp3. */
export const synthesizeVoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    text: z.string().min(1).max(4000),
    voice: z.string().max(30).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: settings } = await supabase
      .from("workspace_voice_settings" as any)
      .select("*").eq("owner_id", userId).maybeSingle();
    const s: any = settings || DEFAULTS;
    if (s.voice_enabled === false || s.tts_enabled === false) {
      throw new Error("Text-to-speech disabled");
    }
    const { synthesizeSpeech } = await import("./voice-ai.server");
    return synthesizeSpeech({ text: data.text, voice: data.voice || s.voice_name, model: s.tts_model });
  });

/**
 * Preview a TTS voice — bypasses workspace enable/disable gates so the user
 * can audition voices BEFORE saving settings. Still auth-gated.
 */
export const previewVoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    text: z.string().min(1).max(500),
    voice: z.string().min(1).max(30),
  }).parse(d))
  .handler(async ({ data }) => {
    if (!process.env.LOVABLE_API_KEY) {
      throw new Error("Voice provider unavailable: LOVABLE_API_KEY not configured");
    }
    try {
      const { synthesizeSpeech } = await import("./voice-ai.server");
      return await synthesizeSpeech({ text: data.text, voice: data.voice, format: "mp3" });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error("[previewVoice] TTS failed", { voice: data.voice, error: msg });
      throw new Error(`TTS failed: ${msg}`);
    }
  });

/** Lightweight check: is the voice provider configured on this workspace? */
export const getVoiceProviderStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => ({ available: !!process.env.LOVABLE_API_KEY }));
