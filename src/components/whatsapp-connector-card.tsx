import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Plug, Loader2, RefreshCw, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  getConnectorStatus,
  setConnectorEnabled,
  testConnector,
  sendConnectorTestMessage,
  saveConnectorApiKey,
} from "@/lib/whatsapp-connector.functions";

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-dashed py-1.5 text-xs last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium text-right break-all">{value ?? "—"}</span>
    </div>
  );
}

export function WhatsAppConnectorCard({ onCopy }: { onCopy: (s: string) => void }) {
  const qc = useQueryClient();
  const status = useServerFn(getConnectorStatus);
  const toggle = useServerFn(setConnectorEnabled);
  const test = useServerFn(testConnector);
  const sendTest = useServerFn(sendConnectorTestMessage);
  const saveKey = useServerFn(saveConnectorApiKey);
  const [to, setTo] = useState("");
  const [apiKey, setApiKey] = useState("");

  const q = useQuery({ queryKey: ["wa-connector-status"], queryFn: () => status({} as any), staleTime: 30_000 });
  const d: any = q.data;
  const cfg = d?.settings ?? {};
  const phone = d?.phone ?? {};

  const mToggle = useMutation({
    mutationFn: (enabled: boolean) => toggle({ data: { enabled } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["wa-connector-status"] }); toast.success("Saved"); },
    onError: (e: any) => toast.error(e.message),
  });
  const mTest = useMutation({
    mutationFn: () => test({} as any),
    onSuccess: (r: any) => {
      qc.invalidateQueries({ queryKey: ["wa-connector-status"] });
      r.ok ? toast.success("Connection verified") : toast.error(r.error);
    },
  });
  const mSend = useMutation({
    mutationFn: () => sendTest({ data: { to, body: "Test message from SML Solutions ✅" } }),
    onSuccess: (r: any) => (r.ok ? toast.success("Test message sent") : toast.error(r.error)),
  });

  const mSaveKey = useMutation({
    mutationFn: (value: string) => saveKey({ data: { apiKey: value } }),
    onSuccess: (r: any) => {
      setApiKey("");
      qc.invalidateQueries({ queryKey: ["wa-connector-status"] });
      toast.success(r?.cleared ? "Using the shared connection again" : "Your WhatsApp connection key saved");
    },
    onError: (e: any) => toast.error(e.message),
  });

  const webhookUrl = typeof window !== "undefined" ? `${window.location.origin}/api/public/whatsapp/webhook` : "";

  return (
    <div className="rounded-xl border bg-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Plug className="h-4 w-4 text-sky-600" />
          <h3 className="font-display text-base font-semibold">WhatsApp · Business Connector</h3>
          <Badge variant="outline" className="bg-sky-500/15 text-sky-700 border-sky-500/30">Managed</Badge>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-muted-foreground">Enabled</span>
          <Switch checked={!!cfg.connector_enabled} onCheckedChange={(v) => mToggle.mutate(v)} />
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        Uses your connected WhatsApp Business account — no tokens to paste. Runs alongside Twilio and your manual
        Meta setup; each conversation replies on the channel it arrived from.
      </p>

      {q.isLoading ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" /> Loading…</div>
      ) : (
        <div className="rounded-lg border bg-secondary/30 px-3 py-2">
          <Row label="Connector linked" value={d?.linked ? "Yes" : "No — add your own connection key below"} />
          <Row
            label="Account used"
            value={d?.usingOwnKey ? `Your own account (${cfg.connector_api_key})` : "Shared workspace account"}
          />
          <Row label="Business number" value={phone.display_phone_number ?? cfg.connector_display_phone_number} />
          <Row label="Verified name" value={phone.verified_name} />
          <Row label="Number status" value={phone.status} />
          <Row label="Code verification" value={phone.code_verification_status} />
          <Row label="Quality rating" value={phone.quality_rating} />
          <Row label="Last inbound" value={cfg.connector_last_inbound_at ? new Date(cfg.connector_last_inbound_at).toLocaleString() : "—"} />
          {(d?.error || cfg.connector_last_error) && (
            <Row label="Last error" value={<span className="text-destructive break-all whitespace-pre-wrap">{d?.error ?? cfg.connector_last_error}</span>} />
          )}
        </div>
      )}

      <div className="rounded-md border border-dashed bg-secondary/30 px-3 py-2 text-[11px] text-muted-foreground space-y-1">
        <div className="font-medium text-foreground">Incoming messages webhook</div>
        <div className="flex items-center gap-2">
          <code className="flex-1 break-all">{webhookUrl}</code>
          <Button size="sm" variant="ghost" onClick={() => onCopy(webhookUrl)}>Copy</Button>
        </div>
        <div>Deliveries are routed automatically by the connector — no setup needed in Meta.</div>
      </div>

      <div className="rounded-md border bg-background px-3 py-2 space-y-2">
        <div className="text-xs font-medium">Your own WhatsApp account</div>
        <p className="text-[11px] text-muted-foreground">
          Paste your own WhatsApp Business connection key to use your own number. Leave empty to keep using the shared
          account already set up here.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="h-8 flex-1 min-w-48"
            type="password"
            placeholder={d?.usingOwnKey ? "Replace saved key…" : "Connection key"}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />
          <Button size="sm" onClick={() => mSaveKey.mutate(apiKey)} disabled={!apiKey || mSaveKey.isPending}>
            {mSaveKey.isPending ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
            Save
          </Button>
          {d?.usingOwnKey && (
            <Button size="sm" variant="ghost" onClick={() => mSaveKey.mutate("")} disabled={mSaveKey.isPending}>
              Remove
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => mTest.mutate()} disabled={mTest.isPending}>
          {mTest.isPending ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <RefreshCw className="mr-1 h-3 w-3" />}
          Test connection
        </Button>
        <Input className="h-8 w-48" placeholder="+92300..." value={to} onChange={(e) => setTo(e.target.value)} />
        <Button size="sm" onClick={() => mSend.mutate()} disabled={!to || mSend.isPending}>
          {mSend.isPending ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Send className="mr-1 h-3 w-3" />}
          Send test message
        </Button>
      </div>
    </div>
  );
}
