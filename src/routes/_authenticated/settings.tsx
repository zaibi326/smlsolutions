import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { getSettings, saveSettings } from "@/lib/settings.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

const opts = queryOptions({ queryKey: ["settings"], queryFn: () => getSettings() });

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({ meta: [{ title: "Settings — Inboxly" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(opts),
  component: SettingsPage,
});

function SettingsPage() {
  const { data } = useSuspenseQuery(opts);
  const s = data.settings as any ?? {};
  const [provider, setProvider] = useState<"twilio" | "meta">((s.provider as any) ?? "twilio");
  const [twilioPhone, setTwilioPhone] = useState(s.twilio_phone_number ?? "");
  const [metaPhoneId, setMetaPhoneId] = useState(s.meta_phone_number_id ?? "");
  const [metaBaId, setMetaBaId] = useState(s.meta_business_account_id ?? "");
  const [verifyToken, setVerifyToken] = useState(s.webhook_verify_token ?? "");
  const [voice, setVoice] = useState(!!s.ai_voice_replies);
  const save = useServerFn(saveSettings);
  const qc = useQueryClient();

  const onSave = async () => {
    try {
      await save({ data: {
        provider, twilio_phone_number: twilioPhone || null,
        meta_phone_number_id: metaPhoneId || null, meta_business_account_id: metaBaId || null,
        webhook_verify_token: verifyToken || null, ai_voice_replies: voice,
        is_connected: provider === "twilio" ? !!twilioPhone : !!metaPhoneId,
      }});
      qc.invalidateQueries({ queryKey: ["settings"] });
      toast.success("Settings saved");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Save failed"); }
  };

  const webhookUrl = typeof window !== "undefined"
    ? `${window.location.origin}/api/public/webhooks/${provider}`
    : "";

  return (
    <div className="mx-auto h-full max-w-3xl overflow-auto p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold">Settings</h1>
          <p className="text-sm text-muted-foreground">Connect your WhatsApp provider</p>
        </div>
        <Badge className={s.is_connected ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"}>
          {s.is_connected ? "Connected" : "Not connected"}
        </Badge>
      </div>

      <Tabs value={provider} onValueChange={(v) => setProvider(v as any)} className="mt-6">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="twilio">Twilio WhatsApp</TabsTrigger>
          <TabsTrigger value="meta">Meta Cloud API</TabsTrigger>
        </TabsList>
        <TabsContent value="twilio" className="space-y-4 rounded-lg border border-border bg-card p-6">
          <div>
            <Label>Twilio WhatsApp phone number</Label>
            <Input value={twilioPhone} onChange={(e) => setTwilioPhone(e.target.value)} placeholder="whatsapp:+14155238886" />
          </div>
          <div className="rounded-md bg-secondary/60 p-3 text-xs">
            <div className="font-medium">Webhook URL (set in Twilio console):</div>
            <code className="mt-1 block break-all">{webhookUrl}</code>
          </div>
          <p className="text-xs text-muted-foreground">Add your Twilio Account SID, Auth Token, and API key by connecting the Twilio connector — or store as secrets.</p>
        </TabsContent>
        <TabsContent value="meta" className="space-y-4 rounded-lg border border-border bg-card p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div><Label>Phone Number ID</Label><Input value={metaPhoneId} onChange={(e) => setMetaPhoneId(e.target.value)} placeholder="123456789012345" /></div>
            <div><Label>Business Account ID</Label><Input value={metaBaId} onChange={(e) => setMetaBaId(e.target.value)} /></div>
          </div>
          <div><Label>Webhook verify token</Label><Input value={verifyToken} onChange={(e) => setVerifyToken(e.target.value)} placeholder="my-secret-token" /></div>
          <div className="rounded-md bg-secondary/60 p-3 text-xs">
            <div className="font-medium">Webhook URL (set in Meta App Dashboard):</div>
            <code className="mt-1 block break-all">{webhookUrl}</code>
          </div>
          <p className="text-xs text-muted-foreground">Add your Meta access token as a secret (META_WHATSAPP_TOKEN) so the server can send replies.</p>
        </TabsContent>
      </Tabs>

      <div className="mt-6 flex items-center justify-between rounded-lg border border-border bg-card p-4">
        <div>
          <div className="text-sm font-medium">AI voice replies</div>
          <div className="text-xs text-muted-foreground">Reply to voice notes with AI-generated audio (requires ElevenLabs key)</div>
        </div>
        <Switch checked={voice} onCheckedChange={setVoice} />
      </div>

      <Button onClick={onSave} className="mt-6 gradient-brand border-0 text-white">Save settings</Button>
    </div>
  );
}
