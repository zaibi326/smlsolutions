import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getVoiceSettings, saveVoiceSettings } from "@/lib/voice.functions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { Loader2, Mic } from "lucide-react";

const LANGS = [
  { v: "auto", l: "Auto-detect" },
  { v: "en", l: "English" }, { v: "ur", l: "Urdu" }, { v: "ar", l: "Arabic" },
  { v: "fa", l: "Persian" }, { v: "hi", l: "Hindi" }, { v: "fr", l: "French" },
  { v: "de", l: "German" }, { v: "es", l: "Spanish" },
];
const VOICES = ["alloy","ash","ballad","coral","echo","sage","shimmer","verse","marin","cedar"];

export function VoiceSettingsPanel() {
  const qc = useQueryClient();
  const get = useServerFn(getVoiceSettings);
  const save = useServerFn(saveVoiceSettings);
  const { data, isLoading } = useQuery({ queryKey: ["voice-settings"], queryFn: () => get() });
  const [s, setS] = useState<any>(null);
  useEffect(() => { if (data) setS(data); }, [data]);
  const [busy, setBusy] = useState(false);

  if (isLoading || !s) return <div className="p-6"><Loader2 className="h-4 w-4 animate-spin" /></div>;

  const set = (k: string, v: any) => setS({ ...s, [k]: v });

  const submit = async () => {
    setBusy(true);
    try {
      await save({ data: {
        voice_enabled: !!s.voice_enabled, stt_enabled: !!s.stt_enabled, tts_enabled: !!s.tts_enabled,
        voice_language: s.voice_language, voice_provider: s.voice_provider, voice_name: s.voice_name,
        auto_play_responses: !!s.auto_play_responses, whatsapp_voice_reply: !!s.whatsapp_voice_reply,
      }});
      await qc.invalidateQueries({ queryKey: ["voice-settings"] });
      toast.success("Voice AI settings saved");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Save failed"); }
    finally { setBusy(false); }
  };

  return (
    <div className="rounded-xl border bg-card p-5 space-y-5">
      <div className="flex items-center gap-2">
        <Mic className="h-4 w-4 text-primary" />
        <h3 className="font-medium">Voice AI</h3>
      </div>
      <p className="text-xs text-muted-foreground">
        Workspace-scoped. Every workspace controls its own Voice AI — no sharing across tenants.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        <Toggle label="Enable Voice AI" v={s.voice_enabled} on={(b) => set("voice_enabled", b)} />
        <Toggle label="Speech-to-Text" v={s.stt_enabled} on={(b) => set("stt_enabled", b)} />
        <Toggle label="Text-to-Speech" v={s.tts_enabled} on={(b) => set("tts_enabled", b)} />
        <Toggle label="Auto-play AI replies" v={s.auto_play_responses} on={(b) => set("auto_play_responses", b)} />
        <Toggle label="Reply to WhatsApp voice notes" v={s.whatsapp_voice_reply} on={(b) => set("whatsapp_voice_reply", b)} />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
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
        <div>
          <Label className="text-xs">TTS voice</Label>
          <Select value={s.voice_name} onValueChange={(v) => set("voice_name", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{VOICES.map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>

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
