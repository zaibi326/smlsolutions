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
  // Keep regional dialects verbatim (Memoni, Sindhi, Kutchi, Gujarati…) — never normalise to Urdu/Hindi.
  const DIALECT_PROMPT = "Transcribe exactly as spoken, word for word, in the speaker's own language or dialect (it may be Memoni, Kutchi, Sindhi, Gujarati, Punjabi, Urdu or English). Do not translate or convert it into standard Urdu or Hindi. Keep dialect words as spoken.";
  fd.append("prompt", DIALECT_PROMPT);

  let res = await fetch(`${GATEWAY}/audio/transcriptions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${requireKey()}` },
    body: fd,
  });
  if (res.status === 400) {
    // Model may reject `prompt` — retry once without it.
    fd.delete("prompt");
    res = await fetch(`${GATEWAY}/audio/transcriptions`, {
      method: "POST", headers: { Authorization: `Bearer ${requireKey()}` }, body: fd,
    });
  }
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

/** Synthesize speech → returns audio bytes (base64) with verified mime. */
export async function synthesizeSpeech(args: {
  text: string;
  voice?: string;
  model?: string;
  format?: "mp3" | "wav" | "opus";
}): Promise<{ base64: string; mime: string; format: string; bytes: number }> {
  const format = args.format || "mp3";
  const voice = args.voice || "alloy";
  const body = {
    model: args.model || "openai/gpt-4o-mini-tts",
    input: args.text.slice(0, 4000),
    voice,
    response_format: format,
  };
  console.log("[TTS] request", { voice, format, model: body.model, textLen: body.input.length });
  const res = await fetch(`${GATEWAY}/audio/speech`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${requireKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const ctype = res.headers.get("content-type") || "";
  if (!res.ok) {
    const errTxt = await res.text().catch(() => "");
    console.error("[TTS] failed", { status: res.status, ctype, body: errTxt.slice(0, 300) });
    throw new Error(`TTS failed ${res.status}: ${errTxt.slice(0, 200)}`);
  }
  if (ctype.includes("application/json")) {
    const txt = await res.text().catch(() => "");
    console.error("[TTS] unexpected JSON body", { ctype, body: txt.slice(0, 300) });
    throw new Error(`TTS returned JSON instead of audio: ${txt.slice(0, 200)}`);
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  // Sniff magic bytes to confirm actual format
  let detected: string = format;
  if (buf.length >= 4) {
    const [b0, b1, b2, b3] = [buf[0], buf[1], buf[2], buf[3]];
    if (b0 === 0x52 && b1 === 0x49 && b2 === 0x46 && b3 === 0x46) detected = "wav";
    else if (b0 === 0x49 && b1 === 0x44 && b2 === 0x33) detected = "mp3";
    else if (b0 === 0xff && (b1 & 0xe0) === 0xe0) detected = "mp3";
    else if (b0 === 0x4f && b1 === 0x67 && b2 === 0x67 && b3 === 0x53) detected = "ogg";
    else if (b0 === 0x66 && b1 === 0x4c && b2 === 0x61 && b3 === 0x43) detected = "flac";
  }
  const mime =
    detected === "mp3" ? "audio/mpeg" :
    detected === "wav" ? "audio/wav" :
    detected === "ogg" ? "audio/ogg" :
    detected === "flac" ? "audio/flac" :
    ctype || "application/octet-stream";
  console.log("[TTS] success", { voice, requested: format, detected, mime, bytes: buf.length, ctype });
  // Chunked base64 encode (avoid stack overflow for large buffers)
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < buf.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, Array.from(buf.subarray(i, i + CHUNK)) as any);
  }
  return { base64: btoa(bin), mime, format: detected, bytes: buf.length };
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
