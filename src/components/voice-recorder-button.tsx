import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Mic, Square, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

type Props = {
  onAudio: (args: { base64: string; mime: string; duration_sec: number }) => Promise<void> | void;
  disabled?: boolean;
};

export function VoiceRecorderButton({ onAudio, disabled }: Props) {
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const mediaRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef<number>(0);

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/webm", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t)) || "audio/webm";
      const rec = new MediaRecorder(stream, { mimeType: mime });
      chunksRef.current = [];
      startedAtRef.current = Date.now();
      rec.ondataavailable = (e) => e.data.size && chunksRef.current.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const duration = Math.round((Date.now() - startedAtRef.current) / 1000);
        const blob = new Blob(chunksRef.current, { type: rec.mimeType });
        if (blob.size < 1024) { toast.error("Recording too short"); setBusy(false); return; }
        const buf = await blob.arrayBuffer();
        const u8 = new Uint8Array(buf);
        let bin = "";
        for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
        const base64 = btoa(bin);
        setBusy(true);
        try { await onAudio({ base64, mime: rec.mimeType, duration_sec: duration }); }
        catch (e) { toast.error(e instanceof Error ? e.message : "Voice send failed"); }
        finally { setBusy(false); }
      };
      mediaRef.current = rec;
      rec.start();
      setRecording(true);
    } catch (e) {
      toast.error("Microphone access denied");
    }
  };

  const stop = () => {
    mediaRef.current?.stop();
    setRecording(false);
  };

  return (
    <Button
      type="button"
      size="sm"
      variant={recording ? "destructive" : "outline"}
      disabled={disabled || busy}
      onClick={recording ? stop : start}
      title={recording ? "Stop & send" : "Record voice"}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" />
        : recording ? <Square className="h-4 w-4" />
        : <Mic className={cn("h-4 w-4")} />}
    </Button>
  );
}
