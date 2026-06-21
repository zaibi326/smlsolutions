// Voice AI helpers: STT + TTS via Lovable AI Gateway.
// Server-only — never import from client modules.

const GATEWAY = "https://ai.gateway.lovable.dev/v1";

function requireKey(): string {
  const k = process.env.LOVABLE_API_KEY;
  if (!k) throw new Error("LOVABLE_API_KEY missing");
  return k;
}

/** Transcribe audio bytes via Lovable AI. Accepts raw bytes + mime. */
export async function transcribeAudio(args: {
  bytes: ArrayBuffer | Uint8Array;
  mime?: string;
  filename?: string;
  model?: string;
  language?: string;
}): Promise<{ text: string }> {
  const mime = args.mime || "audio/webm";
  const ext = mime.includes("mp4") ? "mp4"
    : mime.includes("mpeg") ? "mp3"
    : mime.includes("wav") ? "wav"
    : mime.includes("ogg") ? "ogg"
    : "webm";
  const blob = new Blob([args.bytes as any], { type: mime });
  const fd = new FormData();
  fd.append("model", args.model || "openai/gpt-4o-mini-transcribe");
  fd.append("file", blob, args.filename || `audio.${ext}`);
  if (args.language && args.language !== "auto") fd.append("language", args.language);

  const res = await fetch(`${GATEWAY}/audio/transcriptions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${requireKey()}` },
    body: fd,
  });
  if (!res.ok) throw new Error(`STT failed ${res.status}: ${await res.text().catch(() => "")}`);
  const j = await res.json().catch(() => ({} as any));
  return { text: (j.text || "").trim() };
}

/** Transcribe a remote audio URL (used for WhatsApp media). */
export async function transcribeAudioUrl(url: string, opts?: { model?: string; language?: string; authHeader?: string }) {
  const headers: Record<string, string> = {};
  if (opts?.authHeader) headers.Authorization = opts.authHeader;
  const r = await fetch(url, { headers });
  if (!r.ok) throw new Error(`fetch audio failed ${r.status}`);
  const mime = r.headers.get("content-type") || "audio/ogg";
  const buf = await r.arrayBuffer();
  return transcribeAudio({ bytes: buf, mime, model: opts?.model, language: opts?.language });
}

/** Synthesize speech → returns mp3 bytes (base64). */
export async function synthesizeSpeech(args: {
  text: string;
  voice?: string;
  model?: string;
  format?: "mp3" | "wav" | "opus";
}): Promise<{ base64: string; mime: string }> {
  const format = args.format || "mp3";
  const res = await fetch(`${GATEWAY}/audio/speech`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${requireKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: args.model || "openai/gpt-4o-mini-tts",
      input: args.text.slice(0, 4000),
      voice: args.voice || "alloy",
      response_format: format,
    }),
  });
  if (!res.ok) throw new Error(`TTS failed ${res.status}: ${await res.text().catch(() => "")}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
  return { base64: btoa(bin), mime: `audio/${format}` };
}

/** Upload generated voice-note bytes to the `voice-notes` private bucket and return a signed URL. */
export async function uploadVoiceNote(args: {
  ownerId: string;
  conversationId: string;
  base64: string;
  mime?: string;
}): Promise<{ url: string; path: string; mime: string }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const mime = args.mime || "audio/mpeg";
  const ext = mime.includes("wav") ? "wav" : mime.includes("ogg") ? "ogg" : "mp3";
  const bin = atob(args.base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const path = `${args.ownerId}/${args.conversationId}/${crypto.randomUUID()}.${ext}`;
  const up = await supabaseAdmin.storage.from("voice-notes").upload(path, bytes, {
    contentType: mime, upsert: false,
  });
  if (up.error) throw new Error(`voice-notes upload failed: ${up.error.message}`);
  // 7-day signed URL — WhatsApp fetches the audio shortly after we send it.
  const signed = await supabaseAdmin.storage.from("voice-notes").createSignedUrl(path, 60 * 60 * 24 * 7);
  if (signed.error || !signed.data?.signedUrl) throw new Error(`signed url failed: ${signed.error?.message}`);
  return { url: signed.data.signedUrl, path, mime };
}

export const VOICE_OPTIONS = [
  "alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse", "marin", "cedar",
];
