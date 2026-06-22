import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getVoiceSettings, saveVoiceSettings, previewVoice, getVoiceProviderStatus } from "@/lib/voice.functions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { Loader2, Mic, Play } from "lucide-react";

const LANGS = [
  { v: "auto", l: "Auto-detect" },
  { v: "en", l: "English" }, { v: "ur", l: "Urdu" }, { v: "ar", l: "Arabic" },
  { v: "fa", l: "Persian" }, { v: "hi", l: "Hindi" }, { v: "fr", l: "French" },
  { v: "de", l: "German" }, { v: "es", l: "Spanish" },
];

// Curated presets mapped to underlying TTS voices.
// Always honored — the pipeline reads `voice_name` and never auto-switches.
const VOICE_PRESETS: { id: string; label: string; gender: "Female" | "Male"; sample: string }[] = [
  { id: "shimmer", label: "Female Receptionist", gender: "Female", sample: "Hello, thank you for calling. How may I help you today?" },
  { id: "sage",    label: "Professional Female", gender: "Female", sample: "Hi, I'd be glad to walk you through our services." },
  { id: "coral",   label: "Support Female",      gender: "Female", sample: "Hi there, I'm here to help resolve your issue." },
  { id: "verse",   label: "Professional Male",   gender: "Male",   sample: "Good day, let me share a quick overview with you." },
  { id: "ash",     label: "Sales Expert Male",   gender: "Male",   sample: "Hey! Let me show you how this can grow your business." },
];

export function VoiceSettingsPanel() {
  const qc = useQueryClient();
  const get = useServerFn(getVoiceSettings);
  const save = useServerFn(saveVoiceSettings);
  const tts = useServerFn(previewVoice);
  const status = useServerFn(getVoiceProviderStatus);
  const { data: providerStatus } = useQuery({ queryKey: ["voice-provider-status"], queryFn: () => status() });
  const providerAvailable = providerStatus?.available !== false;
  const { data, isLoading } = useQuery({ queryKey: ["voice-settings"], queryFn: () => get() });
  const [s, setS] = useState<any>(null);
  useEffect(() => { if (data) setS(data); }, [data]);
  const [busy, setBusy] = useState(false);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [debug, setDebug] = useState<{
    voice?: string; mime?: string; format?: string; bytes?: number;
    urlLen?: number; canPlayMpeg?: string; canPlayWav?: string;
    status?: string; error?: string;
  } | null>(null);

  if (isLoading || !s) return <div className="p-6"><Loader2 className="h-4 w-4 animate-spin" /></div>;

  const set = (k: string, v: any) => setS({ ...s, [k]: v });
  const current = VOICE_PRESETS.find((p) => p.id === s.voice_name) ?? VOICE_PRESETS[0];

  const submit = async () => {
    setBusy(true);
    try {
      await save({ data: {
        voice_enabled: !!s.voice_enabled, stt_enabled: !!s.stt_enabled, tts_enabled: !!s.tts_enabled,
        voice_language: s.voice_language, voice_provider: s.voice_provider, voice_name: s.voice_name,
        auto_play_responses: !!s.auto_play_responses, whatsapp_voice_reply: !!s.whatsapp_voice_reply,
        voice_reply_for_text: !!s.voice_reply_for_text,
      }});
      await qc.invalidateQueries({ queryKey: ["voice-settings"] });
      toast.success("Voice AI settings saved");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Save failed"); }
    finally { setBusy(false); }
  };

  const playSample = async (voiceId: string, text: string) => {
    // Create the Audio element SYNCHRONOUSLY within the user gesture to preserve
    // autoplay permission. We'll set src once the async TTS request resolves.
    const audio = new Audio();
    audio.preload = "auto";
    if (audioRef.current) { audioRef.current.pause(); audioRef.current.src = ""; }
    audioRef.current = audio;

    try {
      setPreviewing(voiceId);
      setDebug({ voice: voiceId, status: "requesting TTS…" });
      const res: any = await tts({ data: { text, voice: voiceId } });
      if (!res?.base64) throw new Error("Empty audio response from provider");

      // Decode base64 → bytes
      const bin = atob(res.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      if (bytes.length === 0) throw new Error("Decoded audio is 0 bytes");

      const mime = res.mime || "audio/mpeg";
      const blob = new Blob([bytes], { type: mime });
      const url = URL.createObjectURL(blob);
      const canPlayMpeg = audio.canPlayType("audio/mpeg");
      const canPlayWav = audio.canPlayType("audio/wav");
      const dbg = {
        voice: voiceId, mime, format: res.format, bytes: bytes.length,
        urlLen: url.length, canPlayMpeg, canPlayWav, status: "loading audio…",
      };
      setDebug(dbg);
      console.log("[VoiceSettings] preview ready", dbg);

      audio.onended = () => { setPreviewing(null); URL.revokeObjectURL(url); setDebug((d) => d ? { ...d, status: "ended" } : d); };
      audio.onerror = () => {
        setPreviewing(null);
        const code = audio.error?.code;
        const map: Record<number, string> = { 1: "aborted", 2: "network", 3: "decode error", 4: "format not supported" };
        const reason = code ? (map[code] || `code ${code}`) : "unknown";
        const msg = audio.error?.message || "";
        console.error("[VoiceSettings] HTMLAudio error", { voiceId, reason, msg, mime, format: res.format, bytes: bytes.length });
        setDebug((d) => d ? { ...d, status: "error", error: `${reason}${msg ? ` — ${msg}` : ""}` } : d);
        // Fallback: try data URL (some browsers handle blob URLs differently in iframes)
        const dataUrl = `data:${mime};base64,${res.base64}`;
        const fb = new Audio(dataUrl);
        audioRef.current = fb;
        fb.onended = () => { setPreviewing(null); setDebug((d) => d ? { ...d, status: "ended (data-url fallback)" } : d); };
        fb.onerror = () => {
          setPreviewing(null);
          URL.revokeObjectURL(url);
          toast.error(`Playback failed: ${reason} (${mime})`);
        };
        fb.play().catch((e) => {
          URL.revokeObjectURL(url);
          toast.error(`Playback failed: ${e instanceof Error ? e.message : String(e)}`);
        });
      };
      audio.src = url;
      await audio.play();
      setDebug((d) => d ? { ...d, status: "playing" } : d);
    } catch (e) {
      setPreviewing(null);
      const msg = e instanceof Error ? e.message : String(e);
      console.error("[VoiceSettings] preview failed", { voiceId, error: msg });
      setDebug((d) => ({ ...(d || { voice: voiceId }), status: "error", error: msg }));
      toast.error(msg || "Preview failed");
    }
  };

  return (
    <div className="rounded-xl border bg-card p-5 space-y-5">
      <div className="flex items-center gap-2">
        <Mic className="h-4 w-4 text-primary" />
        <h3 className="font-medium">Voice AI</h3>
      </div>
      <p className="text-xs text-muted-foreground">
        Workspace-scoped. The selected voice is always used for replies — no automatic switching.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        <Toggle label="Enable Voice AI" v={s.voice_enabled} on={(b) => set("voice_enabled", b)} />
        <Toggle label="Speech-to-Text" v={s.stt_enabled} on={(b) => set("stt_enabled", b)} />
        <Toggle label="Text-to-Speech" v={s.tts_enabled} on={(b) => set("tts_enabled", b)} />
        <Toggle label="Auto-play AI replies" v={s.auto_play_responses} on={(b) => set("auto_play_responses", b)} />
        <Toggle label="Reply to WhatsApp voice notes" v={s.whatsapp_voice_reply} on={(b) => set("whatsapp_voice_reply", b)} />
        <Toggle label="Reply to Text Messages with Voice" v={s.voice_reply_for_text} on={(b) => set("voice_reply_for_text", b)} />

      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label className="text-xs">Voice language</Label>
          <Select value={s.voice_language} onValueChange={(v) => set("voice_language", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{LANGS.map((l) => <SelectItem key={l.v} value={l.v}>{l.l}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs">Voice provider</Label>
          <Select value={s.voice_provider} onValueChange={(v) => set("voice_provider", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="lovable">Lovable AI (built-in)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-2">
        <Label className="text-xs">TTS voice</Label>
        <Select value={s.voice_name} onValueChange={(v) => set("voice_name", v)}>
          <SelectTrigger>
            <SelectValue>
              {current.label} <span className="text-muted-foreground">({current.gender})</span>
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {VOICE_PRESETS.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.label} <span className="text-muted-foreground">({p.gender})</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="rounded-lg border p-3 space-y-2">
          <p className="text-xs text-muted-foreground">
            {providerAvailable
              ? "Preview voices before selecting:"
              : "Voice provider unavailable — Play Sample is disabled."}
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {VOICE_PRESETS.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-2 rounded-md border bg-background px-3 py-2">
                <div className="min-w-0">
                  <div className="text-sm truncate">{p.label}</div>
                  <div className="text-[10px] text-muted-foreground">{p.gender}{s.voice_name === p.id ? " · Selected" : ""}</div>
                </div>
                <Button
                  type="button" size="sm" variant="outline"
                  onClick={() => playSample(p.id, p.sample)}
                  disabled={previewing === p.id || !providerAvailable}
                  title={!providerAvailable ? "Voice provider unavailable" : undefined}
                >
                  {previewing === p.id
                    ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    : <><Play className="h-3.5 w-3.5 mr-1" />Play Sample</>}
                </Button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {debug && (
        <div className="rounded-lg border bg-muted/40 p-3 text-xs font-mono space-y-1">
          <div className="font-sans font-medium text-[11px] uppercase tracking-wide text-muted-foreground">Playback debug</div>
          <div>voice: <span className="text-foreground">{debug.voice}</span></div>
          <div>status: <span className="text-foreground">{debug.status}</span></div>
          {debug.mime && <div>mime: {debug.mime} · format: {debug.format}</div>}
          {typeof debug.bytes === "number" && <div>bytes: {debug.bytes.toLocaleString()} · blob url len: {debug.urlLen}</div>}
          {debug.canPlayMpeg !== undefined && <div>canPlay mpeg: "{debug.canPlayMpeg}" · wav: "{debug.canPlayWav}"</div>}
          {debug.error && <div className="text-destructive">error: {debug.error}</div>}
        </div>
      )}



      <Button onClick={submit} disabled={busy} size="sm">
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Save voice settings
      </Button>
    </div>
  );
}

function Toggle({ label, v, on }: { label: string; v: boolean; on: (b: boolean) => void }) {
  return (
    <div className="flex items-center justify-between rounded-lg border p-3">
      <Label className="text-sm">{label}</Label>
      <Switch checked={!!v} onCheckedChange={on} />
    </div>
  );
}
