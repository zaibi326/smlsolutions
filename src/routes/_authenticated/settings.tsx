import { createFileRoute } from "@tanstack/react-router";
import { WhatsAppConnectorCard } from "@/components/whatsapp-connector-card";
import { queryOptions, useQueryClient, useSuspenseQuery, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import {
  getSettings, saveSettings, disconnectProvider,
  testTwilio, testMeta, testAI, testTwilioWhatsApp, sendTestMessage,
  getLogs, clearLogs, getDeliveryLogs,
} from "@/lib/settings.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import {
  CheckCircle2, XCircle, AlertCircle, Copy, Loader2, Send, RotateCw,
  Trash2, Plug, PlugZap, Bot, MessageSquare, Webhook, KeyRound, ShieldCheck, ChevronRight, Activity,
  Calendar as CalendarIcon, Mail, Instagram, HeartPulse, Bell, Mic, BookOpen, ExternalLink,
} from "lucide-react";
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "@/components/ui/accordion";
import { VoiceSettingsPanel } from "@/components/voice-settings-panel";
import { MetaEmbeddedSignupButton } from "@/components/meta-embedded-signup-button";
import { cn } from "@/lib/utils";
import { listIntegrations, saveIntegration, testIntegration, disconnectIntegration } from "@/lib/integrations.functions";
import { startOAuth } from "@/lib/integrations-oauth.functions";
import { listApiKeys, createApiKey, revokeApiKey, listWebhooks, saveWebhook, deleteWebhook } from "@/lib/api-keys.functions";
import { getWorkspaceWebhook, rotateWorkspaceWebhook } from "@/lib/leads.functions";
import { getIntegrationHealth } from "@/lib/integration-health.functions";
import { getBusinessProfile, saveBusinessProfile, testEscalationWebhook } from "@/lib/business.functions";


const settingsOpts = queryOptions({ queryKey: ["settings"], queryFn: () => getSettings(), refetchInterval: 10000 });
const logsOpts = queryOptions({ queryKey: ["provider-logs"], queryFn: () => getLogs(), refetchInterval: 5000 });

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({ meta: [{ title: "Settings — SML Solutions" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(settingsOpts),
  component: SettingsPage,
});

const AI_PROVIDERS = [
  { value: "lovable", label: "Smart Engine (built-in, no key)" },
  { value: "openai", label: "OpenAI" },
  { value: "openrouter", label: "OpenRouter" },
  { value: "anthropic", label: "Anthropic Claude" },
  { value: "google", label: "Google Gemini (via SML Solutions)" },
];

const MODELS_BY_PROVIDER: Record<string, { value: string; label: string }[]> = {
  lovable: [
    { value: "google/gemini-3-flash-preview", label: "Gemini 3 Flash (fast, default)" },
    { value: "google/gemini-2.5-pro", label: "Gemini 2.5 Pro" },
    { value: "google/gemini-2.5-flash", label: "Gemini 2.5 Flash" },
    { value: "openai/gpt-5", label: "GPT-5" },
    { value: "openai/gpt-5-mini", label: "GPT-5 Mini" },
    { value: "openai/gpt-5-nano", label: "GPT-5 Nano" },
  ],
  openai: [
    { value: "gpt-4.1-mini", label: "gpt-4.1-mini" },
    { value: "gpt-4o-mini", label: "gpt-4o-mini" },
    { value: "gpt-4o", label: "gpt-4o" },
    { value: "gpt-4.1", label: "gpt-4.1" },
  ],
  openrouter: [
    { value: "openai/gpt-4o-mini", label: "OpenRouter · GPT-4o mini" },
    { value: "anthropic/claude-3.5-sonnet", label: "OpenRouter · Claude 3.5 Sonnet" },
    { value: "google/gemini-2.0-flash-exp", label: "OpenRouter · Gemini 2.0 Flash" },
    { value: "meta-llama/llama-3.1-70b-instruct", label: "OpenRouter · Llama 3.1 70B" },
  ],
  anthropic: [
    { value: "claude-3-5-sonnet-20241022", label: "Claude 3.5 Sonnet" },
    { value: "claude-3-5-haiku-20241022", label: "Claude 3.5 Haiku" },
  ],
  google: [
    { value: "google/gemini-2.5-pro", label: "Gemini 2.5 Pro" },
    { value: "google/gemini-2.5-flash", label: "Gemini 2.5 Flash" },
  ],
};

function StatusBadge({ status }: { status?: string | null }) {
  const map = {
    connected: { cls: "bg-success/15 text-success border-success/30", icon: CheckCircle2, label: "Connected" },
    invalid: { cls: "bg-destructive/15 text-destructive border-destructive/30", icon: XCircle, label: "Invalid" },
    pending: { cls: "bg-amber-500/15 text-amber-600 border-amber-500/30", icon: AlertCircle, label: "Pending" },
  } as const;
  const k = (status ?? "pending") as keyof typeof map;
  const v = map[k] ?? map.pending;
  const Icon = v.icon;
  return (
    <Badge variant="outline" className={cn("gap-1 font-medium", v.cls)}>
      <Icon className="h-3 w-3" />{v.label}
    </Badge>
  );
}

function SettingsPage() {
  const { data } = useSuspenseQuery(settingsOpts);
  const s = (data.settings ?? {}) as any;
  const qc = useQueryClient();
  const save = useServerFn(saveSettings);
  const testT = useServerFn(testTwilio);
  const testM = useServerFn(testMeta);
  const testA = useServerFn(testAI);
  const disconnect = useServerFn(disconnectProvider);
  const sendTest = useServerFn(sendTestMessage);
  const testTw = useServerFn(testTwilioWhatsApp);

  const [provider, setProvider] = useState<"twilio" | "meta">((s.provider as any) ?? "meta");
  // Twilio (SMS only — WhatsApp uses Meta Cloud API)
  const [tSid, setTSid] = useState(s.twilio_account_sid ?? "");
  const [tToken, setTToken] = useState("");
  const [tPhone, setTPhone] = useState(s.twilio_phone_number ?? "");
  const [smsEnabled, setSmsEnabled] = useState<boolean>(s.sms_enabled !== false);
  // Twilio WhatsApp (separate credentials, secondary channel)
  const [twSid, setTwSid] = useState(s.twilio_wa_account_sid ?? "");
  const [twToken, setTwToken] = useState("");
  const [twPhone, setTwPhone] = useState(s.twilio_wa_phone_number ?? "");
  // Meta WhatsApp Cloud API (primary)
  const [mPhoneId, setMPhoneId] = useState(s.meta_phone_number_id ?? "");
  const [mBaId, setMBaId] = useState(s.meta_business_account_id ?? "");
  const [mToken, setMToken] = useState("");
  const [mVerify, setMVerify] = useState(s.webhook_verify_token ?? "");
  // Meta App credentials for Embedded Signup (per-workspace)
  const [metaAppId, setMetaAppId] = useState(s.meta_app_id ?? "");
  const [metaAppSecret, setMetaAppSecret] = useState("");
  const [metaConfigId, setMetaConfigId] = useState(s.meta_config_id ?? "");
  // Routing & failover
  const DEFAULT_PRIORITY = ["meta_whatsapp", "twilio_whatsapp", "twilio_sms", "email"] as const;
  type Channel = typeof DEFAULT_PRIORITY[number];
  const [priority, setPriority] = useState<Channel[]>(
    (s.channel_priority as Channel[] | undefined) ?? [...DEFAULT_PRIORITY],
  );
  const [routingMode, setRoutingMode] = useState<"parallel" | "failover">(
    (s.routing_mode as any) ?? "parallel",
  );
  const [metaWaEnabled, setMetaWaEnabled] = useState<boolean>(s.meta_wa_enabled !== false);
  const [twilioWaEnabled, setTwilioWaEnabled] = useState<boolean>(s.twilio_wa_enabled !== false);
  const [emailEnabled, setEmailEnabled] = useState<boolean>(s.email_enabled !== false);
  const [autoFailover, setAutoFailover] = useState<boolean>(s.auto_failover !== false);
  const [maxRetry, setMaxRetry] = useState<number>(s.max_retry_attempts ?? 2);
  // Agent
  const [aiProvider, setAiProvider] = useState<string>(s.ai_provider ?? "lovable");
  const [aiKey, setAiKey] = useState("");
  const [aiModel, setAiModel] = useState(s.ai_model ?? "google/gemini-3-flash-preview");
  const [voice, setVoice] = useState(!!s.ai_voice_replies);

  const [busy, setBusy] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("providers");
  const [testTo, setTestTo] = useState("");
  const [testBody, setTestBody] = useState("Hi from SML Solutions 👋");

  const webhookUrl = typeof window !== "undefined"
    ? `${window.location.origin}/api/public/webhooks/${provider}`
    : "";

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["settings"] });
    qc.invalidateQueries({ queryKey: ["integration-health"] });
  };


  const handleSave = async (extra: any = {}) => {
    setBusy("save");
    try {
      await save({ data: {
        provider,
        twilio_account_sid: tSid || null,
        twilio_auth_token: tToken || undefined,
        twilio_phone_number: tPhone || null,
        sms_enabled: smsEnabled,
        twilio_wa_account_sid: twSid || null,
        twilio_wa_auth_token: twToken || undefined,
        twilio_wa_phone_number: twPhone || null,
        meta_phone_number_id: mPhoneId || null,
        meta_business_account_id: mBaId || null,
        meta_access_token: mToken || undefined,
        webhook_verify_token: mVerify || null,
        ai_provider: aiProvider as any,
        ai_api_key: aiKey || undefined,
        ai_model: aiModel,
        ai_voice_replies: voice,
        channel_priority: priority,
        auto_failover: autoFailover,
        max_retry_attempts: maxRetry,
        routing_mode: routingMode,
        meta_wa_enabled: metaWaEnabled,
        twilio_wa_enabled: twilioWaEnabled,
        email_enabled: emailEnabled,
        ...extra,
      }});
      setTToken(""); setTwToken(""); setMToken(""); setAiKey("");
      refresh();
      toast.success("Settings saved");
    } catch (e: any) { toast.error(e?.message ?? "Save failed"); }
    finally { setBusy(null); }
  };

  const handleSaveMetaApp = async () => {
    setBusy("meta-app");
    try {
      const { saveMetaAppCredentials } = await import("@/lib/meta-embedded-signup.functions");
      await saveMetaAppCredentials({ data: {
        meta_app_id: metaAppId || null,
        meta_app_secret: metaAppSecret || null,
        meta_config_id: metaConfigId || null,
      }});
      setMetaAppSecret("");
      qc.invalidateQueries({ queryKey: ["settings"] });
      qc.invalidateQueries({ queryKey: ["meta-es-config"] });
      toast.success("Meta App credentials saved");
    } catch (e: any) { toast.error(e?.message ?? "Save failed"); }
    finally { setBusy(null); }
  };

  const runTest = async (which: "twilio" | "twilio_wa" | "meta" | "ai") => {
    const busyKey = which === "ai" ? "ai" : which;
    setBusy(busyKey);
    try {
      // Save pending values first so the test sees the latest creds
      await handleSave(which === "twilio_wa" ? { provider: "twilio" } : which === "meta" ? { provider: "meta" } : {});
      const fn = which === "twilio" ? testT
        : which === "twilio_wa" ? testTw
        : which === "meta" ? testM
        : testA;
      const r: any = await fn({});
      r?.ok ? toast.success(`${which.toUpperCase()} connection OK`) : toast.error(r?.error ?? `${which} test failed`);
      refresh();
    } catch (e: any) { toast.error(e?.message ?? "Test failed"); }
    finally { setBusy(null); }
  };

  const handleDisconnect = async (p: "twilio" | "twilio_wa" | "meta" | "ai") => {
    setBusy(`dc-${p}`);
    try { await disconnect({ data: { provider: p } }); refresh(); toast.success(`${p} disconnected`); }
    catch (e: any) { toast.error(e?.message); }
    finally { setBusy(null); }
  };

  const handleSendTest = async () => {
    if (!testTo) return toast.error("Enter a destination number");
    setBusy("send");
    try { await sendTest({ data: { to: testTo, body: testBody } }); refresh(); toast.success("Test message sent ✅"); }
    catch (e: any) { toast.error(e?.message ?? "Send failed"); }
    finally { setBusy(null); }
  };

  const copy = (t: string) => { navigator.clipboard.writeText(t); toast.success("Copied"); };

  // Wizard step calc
  const step = useMemo(() => {
    const waOk = s.twilio_wa_status === "connected" || s.meta_status === "connected" || s.twilio_status === "connected";
    const aiOk = s.ai_status === "connected" || aiProvider === "lovable";
    if (!waOk) return 1;
    if (!aiOk) return 2;
    if (!s.onboarding_step || s.onboarding_step < 3) return 3;
    return 4;
  }, [s, aiProvider]);

  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto max-w-5xl space-y-6 p-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold">Provider control panel</h1>
            <p className="text-sm text-muted-foreground">Connect WhatsApp, configure Agent, and monitor live logs — all in one place.</p>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge status={s.is_connected ? "connected" : "pending"} />
          </div>
        </div>

        {/* Wizard */}
        <Wizard step={step} onStepSelect={setActiveTab} />

        {/* Provider status monitor */}
        <StatusMonitor s={s} />



        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="flex flex-wrap h-auto">
            <TabsTrigger value="setup"><BookOpen className="mr-2 h-4 w-4" />Setup Guide</TabsTrigger>
            <TabsTrigger value="providers"><Plug className="mr-2 h-4 w-4" />Communications</TabsTrigger>
            <TabsTrigger value="integrations"><PlugZap className="mr-2 h-4 w-4" />Integrations</TabsTrigger>
            <TabsTrigger value="ai"><Bot className="mr-2 h-4 w-4" />Agent engine</TabsTrigger>
            <TabsTrigger value="voice"><Mic className="mr-2 h-4 w-4" />Voice AI</TabsTrigger>
            <TabsTrigger value="health"><HeartPulse className="mr-2 h-4 w-4" />Connection Health</TabsTrigger>
            <TabsTrigger value="notifications"><Bell className="mr-2 h-4 w-4" />Notifications</TabsTrigger>
            <TabsTrigger value="api"><KeyRound className="mr-2 h-4 w-4" />API Keys</TabsTrigger>
            <TabsTrigger value="webhooks"><Webhook className="mr-2 h-4 w-4" />Webhooks</TabsTrigger>
            <TabsTrigger value="test"><Send className="mr-2 h-4 w-4" />Test message</TabsTrigger>
            <TabsTrigger value="logs"><Activity className="mr-2 h-4 w-4" />Live logs</TabsTrigger>
          </TabsList>

          <TabsContent value="setup" className="space-y-4"><SetupGuidePanel onJump={setActiveTab} /></TabsContent>

          <TabsContent value="integrations" className="space-y-4">
            <IntegrationsPanel />
          </TabsContent>

          <TabsContent value="health" className="space-y-4"><HealthPanel /></TabsContent>
          <TabsContent value="notifications" className="space-y-4"><NotificationsPanel /></TabsContent>
          <TabsContent value="voice" className="space-y-4"><VoiceSettingsPanel /></TabsContent>





          {/* Communications: WhatsApp (primary) · Email (required) · SMS (optional) */}
          <TabsContent value="providers" className="space-y-4">
            {/* Active channels — parallel multi-channel delivery */}
            <div className="rounded-xl border bg-card p-4 space-y-3">
              <div>
                <div className="text-sm font-medium">Active channels</div>
                <div className="text-xs text-muted-foreground">
                  Every enabled & configured channel sends independently. Disable a channel to skip it without removing its credentials.
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <ChannelToggle label="WhatsApp · Meta" checked={metaWaEnabled} onChange={setMetaWaEnabled} />
                <ChannelToggle label="WhatsApp · Twilio" checked={twilioWaEnabled} onChange={setTwilioWaEnabled} />
                <ChannelToggle label="Email · SMTP" checked={emailEnabled} onChange={setEmailEnabled} />
                <ChannelToggle label="SMS · Twilio" checked={smsEnabled} onChange={setSmsEnabled} />
              </div>
              <Button onClick={() => handleSave()} disabled={busy === "save"} size="sm" variant="outline">
                {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Save channel toggles
              </Button>
            </div>

            {/* 1. Meta WhatsApp Cloud API */}
            <div className="rounded-xl border bg-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-primary" />
                  <h3 className="font-display text-base font-semibold">WhatsApp · Meta Cloud API</h3>
                  <Badge variant="outline" className="bg-primary/15 text-primary border-primary/30">Recommended</Badge>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={s.meta_status} />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Primary channel for AI conversations, appointment reminders, follow-ups, lead nurturing, booking confirmations, onboarding and project notifications.
              </p>
              <ProviderHeader title="" status={s.meta_status} lastError={s.meta_last_error} lastTestedAt={s.meta_last_tested_at} />

              {/* Connection method 1: Embedded Signup (recommended) */}
              <div className="rounded-lg border border-dashed bg-background/40 p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="bg-primary/15 text-primary border-primary/30">Recommended</Badge>
                  <h4 className="text-sm font-semibold">Connect via Meta Embedded Signup</h4>
                </div>
                <p className="text-xs text-muted-foreground">
                  One-click flow: pick your Business Manager, WhatsApp Business Account and phone number on Meta — we auto-save credentials, verify the webhook and subscribe your WABA.
                </p>

                {/* Per-workspace Meta App credentials */}
                <div className="rounded-md border bg-card/50 p-3 space-y-3">
                  <div className="text-xs font-medium">Meta App credentials (one-time setup)</div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Meta App ID">
                      <Input value={metaAppId} onChange={(e) => setMetaAppId(e.target.value)} placeholder="123456789012345" />
                    </Field>
                    <Field label="Meta App Secret" hint={s.meta_app_secret_set ? "Saved — leave blank to keep" : "Required"}>
                      <Input type="password" value={metaAppSecret} onChange={(e) => setMetaAppSecret(e.target.value)} placeholder={s.meta_app_secret_set ? "••••" : "App secret"} />
                    </Field>
                    <Field label="Embedded Signup Config ID">
                      <Input value={metaConfigId} onChange={(e) => setMetaConfigId(e.target.value)} placeholder="987654321098765" />
                    </Field>
                  </div>
                  <Button size="sm" variant="outline" onClick={handleSaveMetaApp} disabled={busy === "meta-app"}>
                    {busy === "meta-app" ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : null}
                    Save Meta App credentials
                  </Button>
                  <p className="text-[11px] text-muted-foreground">
                    Get these from developers.facebook.com → your App → Settings → Basic (App ID & Secret) and WhatsApp → Configuration → Embedded Signup (Config ID).
                  </p>
                </div>

                {s.meta_connection_type === "embedded_signup" && s.meta_status === "connected" ? (
                  <div className="text-xs space-y-0.5">
                    <div>✅ <span className="font-medium">{s.meta_business_name ?? "Connected"}</span></div>
                    <div className="text-muted-foreground">Phone: {s.meta_display_phone_number ?? s.meta_phone_number_id}</div>
                    <div className="text-muted-foreground">Connection type: Embedded Signup</div>
                  </div>
                ) : null}
                <MetaEmbeddedSignupButton onConnected={refresh} />
              </div>

              {/* Connection method 2: Manual setup (always available) */}
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <span className="h-px flex-1 bg-border" />
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground">or manual setup</span>
                  <span className="h-px flex-1 bg-border" />
                </div>
                <p className="text-xs text-muted-foreground">
                  Paste credentials from developers.facebook.com if you already manage your own Meta app.
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Phone Number ID"><Input value={mPhoneId} onChange={(e) => setMPhoneId(e.target.value)} placeholder="123456789012345" /></Field>
                  <Field label="Business Account ID"><Input value={mBaId} onChange={(e) => setMBaId(e.target.value)} /></Field>
                  <Field label="Access Token" hint={s.meta_access_token_set ? "Saved — leave blank to keep" : "Required"}>
                    <Input type="password" value={mToken} onChange={(e) => setMToken(e.target.value)} placeholder={s.meta_access_token_set ? s.meta_access_token ?? "••••" : "EAAG..."} />
                  </Field>
                  <Field label="Webhook verify token"><Input value={mVerify} onChange={(e) => setMVerify(e.target.value)} placeholder="my-secret-token" /></Field>
                </div>
              </div>
              <WebhookPanel url={typeof window !== "undefined" ? `${window.location.origin}/api/public/webhooks/meta` : ""} onCopy={copy} />
              <ActionsRow
                onTest={() => { setProvider("meta"); runTest("meta"); }} testing={busy === "meta"}
                onSave={() => { setProvider("meta"); handleSave({ provider: "meta" }); }} saving={busy === "save"}
                onDisconnect={() => handleDisconnect("meta")} disconnecting={busy === "dc-meta"}
                connected={s.meta_status === "connected"}
              />
            </div>

            {/* 1b. Lovable WhatsApp Business connector */}
            <WhatsAppConnectorCard onCopy={copy} />

            {/* 2. Twilio WhatsApp — SECONDARY */}
            <div className="rounded-xl border bg-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-emerald-600" />
                  <h3 className="font-display text-base font-semibold">WhatsApp · Twilio</h3>
                  <Badge variant="outline" className="bg-emerald-500/15 text-emerald-700 border-emerald-500/30">Secondary</Badge>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={s.twilio_wa_status} />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Secondary WhatsApp channel. Used automatically when Meta WhatsApp delivery fails (if auto-failover is on). Uses its own Twilio credentials — independent from Twilio SMS.
              </p>
              <ProviderHeader title="" status={s.twilio_wa_status} lastError={s.twilio_wa_last_error} lastTestedAt={s.twilio_wa_last_tested_at} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Account SID"><Input value={twSid} onChange={(e) => setTwSid(e.target.value)} placeholder="ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" /></Field>
                <Field label="Auth Token" hint={s.twilio_wa_auth_token_set ? "Saved — leave blank to keep" : "Required"}>
                  <Input type="password" value={twToken} onChange={(e) => setTwToken(e.target.value)} placeholder={s.twilio_wa_auth_token_set ? "••••" : "Enter auth token"} />
                </Field>
                <Field label="WhatsApp sender number" hint="E.164, e.g. +14155238886">
                  <Input value={twPhone} onChange={(e) => setTwPhone(e.target.value)} placeholder="+14155238886" />
                </Field>
              </div>
              <div className="space-y-2">
                <WebhookPanel
                  label="Incoming Message Webhook URL"
                  url={typeof window !== "undefined" ? `${window.location.origin}/api/public/webhooks/twilio` : ""}
                  onCopy={copy}
                  hint="Paste into Twilio Console → Messaging → your WhatsApp sender → 'A message comes in' (HTTP POST)."
                />
                <WebhookPanel
                  label="Delivery Status Callback URL"
                  url={typeof window !== "undefined" ? `${window.location.origin}/api/public/hooks/twilio-status` : ""}
                  onCopy={copy}
                  hint="Paste into Twilio Messaging Service → 'Status callback URL' (HTTP POST)."
                />
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed bg-secondary/30 px-3 py-2 text-[11px] text-muted-foreground">
                  <span>Webhook status: <span className="font-medium text-foreground">{s.twilio_last_inbound_at ? "Verified · receiving messages" : "Awaiting first inbound message"}</span></span>
                  <span>Last inbound: <span className="font-medium text-foreground">{s.twilio_last_inbound_at ? new Date(s.twilio_last_inbound_at).toLocaleString() : "—"}</span></span>
                </div>
              </div>
              <ActionsRow
                onTest={() => { setProvider("twilio"); runTest("twilio_wa"); }} testing={busy === "twilio_wa"}
                onSave={() => { setProvider("twilio"); handleSave({ provider: "twilio" }); }} saving={busy === "save"}
                onDisconnect={() => handleDisconnect("twilio_wa")} disconnecting={busy === "dc-twilio_wa"}
                connected={s.twilio_wa_status === "connected"}
              />
            </div>

            {/* 3. Email SMTP — REQUIRED (single source of truth) */}
            <EmailSmtpSection />

            {/* 4. Twilio SMS — OPTIONAL */}
            <div className="rounded-xl border bg-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Send className="h-4 w-4 text-muted-foreground" />
                  <h3 className="font-display text-base font-semibold">SMS · Twilio</h3>
                  <Badge variant="outline" className="bg-muted text-muted-foreground">Optional</Badge>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={s.twilio_status} />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Optional fallback channel — independent from Twilio WhatsApp. When configured and enabled, SML Solutions falls back to SMS after both WhatsApp channels fail.
              </p>

              <div className="flex items-center justify-between rounded-lg border bg-muted/30 p-3">
                <div>
                  <div className="text-sm font-medium">Enable SMS fallback</div>
                  <div className="text-xs text-muted-foreground">Turn off to keep credentials but disable all SMS sending.</div>
                </div>
                <Switch checked={smsEnabled} onCheckedChange={setSmsEnabled} />
              </div>

              <ProviderHeader title="" status={s.twilio_status} lastError={s.twilio_last_error} lastTestedAt={s.twilio_last_tested_at} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Account SID"><Input value={tSid} onChange={(e) => setTSid(e.target.value)} placeholder="ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" /></Field>
                <Field label="Auth Token" hint={s.twilio_auth_token_set ? "Saved — leave blank to keep" : "Optional"}>
                  <Input type="password" value={tToken} onChange={(e) => setTToken(e.target.value)} placeholder={s.twilio_auth_token_set ? "••••" : "Enter auth token"} />
                </Field>
                <Field label="Sender phone number" hint="E.164 format, e.g. +14155238886">
                  <Input value={tPhone} onChange={(e) => setTPhone(e.target.value)} placeholder="+14155238886" />
                </Field>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs">
                <div className="font-medium">Delivery status callback (optional)</div>
                <div className="mt-1 text-muted-foreground">In Twilio Messaging → Senders, set <span className="font-mono">Status callback URL</span> to receive delivery / failure events:</div>
                <code className="mt-2 block break-all rounded bg-background px-2 py-1 font-mono text-[11px]">{(typeof window !== "undefined" ? window.location.origin : "")}/api/public/hooks/twilio-status</code>
              </div>
              <ActionsRow
                onTest={() => { setProvider("twilio"); runTest("twilio"); }} testing={busy === "twilio"}
                onSave={() => handleSave()} saving={busy === "save"}
                onDisconnect={() => handleDisconnect("twilio")} disconnecting={busy === "dc-twilio"}
                connected={s.twilio_status === "connected"}
              />
            </div>

            {/* Advanced routing — optional failover mode */}
            <RoutingPanel
              mode={routingMode}
              setMode={setRoutingMode}
              priority={priority}
              setPriority={setPriority}
              autoFailover={autoFailover}
              setAutoFailover={setAutoFailover}
              maxRetry={maxRetry}
              setMaxRetry={setMaxRetry}
              onSave={() => handleSave()}
              saving={busy === "save"}
            />

            {/* Delivery logs */}
            <DeliveryLogsPanel />

            <div className="flex items-center justify-between rounded-xl border bg-card p-4">
              <div>
                <div className="text-sm font-medium">Agent voice replies</div>
                <div className="text-xs text-muted-foreground">Reply to WhatsApp voice notes with Agent-generated audio.</div>
              </div>
              <Switch checked={voice} onCheckedChange={(v) => { setVoice(v); }} />
            </div>
          </TabsContent>


          {/* Agent */}
          <TabsContent value="ai" className="space-y-4 rounded-xl border bg-card p-6">
            <ProviderHeader title="Agent engine" status={s.ai_status} lastError={s.ai_last_error} lastTestedAt={s.ai_last_tested_at} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Provider">
                <Select value={aiProvider} onValueChange={(v) => { setAiProvider(v); setAiModel(MODELS_BY_PROVIDER[v]?.[0]?.value ?? aiModel); }}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {AI_PROVIDERS.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Model">
                <Select value={aiModel} onValueChange={setAiModel}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(MODELS_BY_PROVIDER[aiProvider] ?? []).map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              {aiProvider !== "lovable" && aiProvider !== "google" && (
                <Field label={`${aiProvider === "openai" ? "OpenAI" : aiProvider === "openrouter" ? "OpenRouter" : "Anthropic"} API Key`} hint={s.ai_api_key_set ? "Saved — leave blank to keep" : "Required"} className="sm:col-span-2">
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input type="password" value={aiKey} onChange={(e) => setAiKey(e.target.value)}
                      placeholder={s.ai_api_key_set ? s.ai_api_key ?? "••••" : "sk-..."} className="pl-9" />
                  </div>
                </Field>
              )}
            </div>
            <p className="flex items-center gap-2 rounded-md bg-secondary/50 p-3 text-xs text-muted-foreground">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Credentials are stored encrypted in your database and protected by row-level security. They are never returned to the browser.
            </p>
            <ActionsRow
              onTest={() => runTest("ai")} testing={busy === "ai"}
              onSave={() => handleSave()} saving={busy === "save"}
              onDisconnect={() => handleDisconnect("ai")} disconnecting={busy === "dc-ai"}
              connected={s.ai_status === "connected"}
            />
          </TabsContent>

          {/* Test message */}
          <TabsContent value="test" className="space-y-4 rounded-xl border bg-card p-6">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-5 w-5 text-primary" />
              <h2 className="font-display text-lg font-semibold">Send a test WhatsApp message</h2>
            </div>
            <p className="text-sm text-muted-foreground">Uses your active provider ({provider}). The recipient must have opted in (sandbox or template).</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="To"><Input value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="+923001234567" /></Field>
              <Field label="Message"><Input value={testBody} onChange={(e) => setTestBody(e.target.value)} /></Field>
            </div>
            <Button onClick={handleSendTest} disabled={busy === "send"} className="gradient-brand border-0 text-white">
              {busy === "send" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Send test
            </Button>
          </TabsContent>

          {/* Logs */}
          <TabsContent value="api" className="space-y-4"><ApiKeysPanel /></TabsContent>
          <TabsContent value="webhooks" className="space-y-4"><WebhooksPanel /></TabsContent>
          <TabsContent value="logs"><LogsPanel /></TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

function Field({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <div className="mb-1 flex items-center justify-between">
        <Label className="text-xs font-medium text-foreground/80">{label}</Label>
        {hint && <span className="text-[10px] text-muted-foreground">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

/** Providers return raw JSON errors; show the message and what to do about it. */
function readableError(raw: string): string {
  let msg = raw;
  let code: number | undefined;
  try {
    const j = JSON.parse(raw);
    msg = j?.error?.message ?? j?.message ?? raw;
    code = j?.error?.code ?? j?.code;
  } catch { /* already plain text */ }
  if (code === 190) return "The Meta access token is wrong or has expired. Create a new token in Meta and save it here.";
  return msg;
}

function ProviderHeader({ title, status, lastError, lastTestedAt }: { title: string; status?: string; lastError?: string | null; lastTestedAt?: string | null }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
      <div>
        <div className="flex items-center gap-2"><h3 className="font-display text-base font-semibold">{title}</h3><StatusBadge status={status} /></div>
        {lastTestedAt && <p className="mt-1 text-xs text-muted-foreground">Last tested {new Date(lastTestedAt).toLocaleString()}</p>}
        {lastError && <p className="mt-1 text-xs text-destructive">{readableError(lastError)}</p>}
      </div>
    </div>
  );
}

function WebhookPanel({ url, onCopy, label = "Webhook URL", hint }: { url: string; onCopy: (s: string) => void; label?: string; hint?: string }) {
  return (
    <div className="rounded-md border border-dashed border-border bg-secondary/40 p-3">
      <div className="mb-1 flex items-center justify-between">
        <div className="text-xs font-medium">{label}</div>
        <Button variant="ghost" size="sm" onClick={() => onCopy(url)}><Copy className="h-3 w-3" />Copy</Button>
      </div>
      <code className="block break-all text-xs text-muted-foreground">{url}</code>
      {hint && <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function ActionsRow({ onTest, testing, onSave, saving, onDisconnect, disconnecting, connected }: any) {
  return (
    <div className="flex flex-wrap gap-2 pt-2">
      <Button onClick={onSave} disabled={saving} className="gradient-brand border-0 text-white">
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlugZap className="h-4 w-4" />}
        Save
      </Button>
      <Button variant="outline" onClick={onTest} disabled={testing}>
        {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCw className="h-4 w-4" />}
        Test connection
      </Button>
      {connected && (
        <Button variant="outline" className="text-destructive hover:text-destructive" onClick={onDisconnect} disabled={disconnecting}>
          {disconnecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
          Disconnect
        </Button>
      )}
    </div>
  );
}

function Wizard({ step, onStepSelect }: { step: number; onStepSelect: (target: string) => void }) {
  const steps = [
    { n: 1, label: "Connect WhatsApp", target: "providers" },
    { n: 2, label: "Connect Agent", target: "ai" },
    { n: 3, label: "Test chatbot", target: "test" },
    { n: 4, label: "Go live", target: "health" },
  ];
  return (
    <div className="flex items-center gap-2 overflow-x-auto rounded-xl border bg-card p-3">
      {steps.map((st, i) => {
        const done = step > st.n;
        const active = step === st.n;
        return (
          <div key={st.n} className="flex items-center gap-2">
            <button type="button" onClick={() => onStepSelect(st.target)} className={cn(
              "flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition",
              done ? "bg-success/15 text-success" : active ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
            )}>
              <span className={cn("grid h-5 w-5 place-items-center rounded-full text-[10px]",
                done ? "bg-success text-white" : active ? "bg-primary text-white" : "bg-background border border-border")}>
                {done ? <CheckCircle2 className="h-3 w-3" /> : st.n}
              </span>
              {st.label}
            </button>
            {i < steps.length - 1 && <ChevronRight className="h-3 w-3 text-muted-foreground" />}
          </div>
        );
      })}
    </div>
  );
}

function LogsPanel() {
  const { data, refetch, isFetching } = useQuery(logsOpts);
  const clear = useServerFn(clearLogs);
  const qc = useQueryClient();
  const handleClear = async () => { await clear({}); qc.invalidateQueries({ queryKey: ["provider-logs"] }); toast.success("Logs cleared"); };
  const logs = data?.logs ?? [];
  return (
    <div className="rounded-xl border bg-card">
      <div className="flex items-center justify-between border-b p-4">
        <div>
          <h2 className="font-display text-lg font-semibold">Live logs</h2>
          <p className="text-xs text-muted-foreground">Auto-refreshes every 5s · webhooks, Agent responses, errors</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            {isFetching ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCw className="h-3 w-3" />} Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={handleClear}><Trash2 className="h-3 w-3" /> Clear</Button>
        </div>
      </div>
      <div className="max-h-[420px] overflow-auto p-2 font-mono text-xs">
        {logs.length === 0 && <div className="p-6 text-center text-muted-foreground">No logs yet. Test a connection or send a message.</div>}
        {logs.map((l: any) => (
          <div key={l.id} className="flex items-start gap-3 border-b border-border/60 px-2 py-1.5 last:border-0">
            <span className="shrink-0 text-muted-foreground">{new Date(l.created_at).toLocaleTimeString()}</span>
            <Badge variant="outline" className={cn("shrink-0 uppercase",
              l.level === "error" ? "border-destructive/40 text-destructive"
              : l.level === "warn" ? "border-amber-500/40 text-amber-600"
              : "border-success/40 text-success")}>
              {l.source}
            </Badge>
            <span className="break-all">{l.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function StatusMonitor({ s }: { s: any }) {
  const fmt = (t?: string | null) => (t ? new Date(t).toLocaleString() : "—");
  const since = (t?: string | null) => {
    if (!t) return null;
    const m = Math.max(0, Math.floor((Date.now() - new Date(t).getTime()) / 60000));
    if (m < 1) return "just now";
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ago`;
    return `${Math.floor(h / 24)}d ago`;
  };
  const twilioWaHasCredentials = !!(s.twilio_wa_account_sid && s.twilio_wa_auth_token_set && s.twilio_wa_phone_number);
  const twilioWaStatus = s.twilio_wa_status === "connected" || (twilioWaHasCredentials && s.twilio_wa_last_tested_at && !s.twilio_wa_last_error)
    ? "connected"
    : s.twilio_wa_status;
  const tiles = [
    {
      key: "twilio_wa",
      title: "Twilio WhatsApp",
      status: twilioWaStatus,
      lines: [
        ["Last tested", fmt(s.twilio_wa_last_tested_at)],
        ["Last inbound", since(s.twilio_last_inbound_at) ?? "no traffic yet"],
        ["Webhook", s.twilio_last_inbound_at ? "verified" : "awaiting first message"],
        ["Sender number", s.twilio_wa_phone_number ?? "—"],
      ],
      err: twilioWaStatus === "connected" ? null : s.twilio_wa_last_error,
    },
    {
      key: "meta",
      title: "Meta Cloud API",
      status: s.meta_status,
      lines: [
        ["Connection", s.meta_connection_type === "embedded_signup" ? "Embedded Signup" : (s.meta_phone_number_id ? "Manual" : "—")],
        ["Business", s.meta_business_name ?? "—"],
        ["Phone number", s.meta_display_phone_number ?? s.meta_phone_number_id ?? "—"],
        ["Webhook verified", s.meta_webhook_verified_at ? fmt(s.meta_webhook_verified_at) : "Not verified"],
        ["Last inbound", since(s.meta_last_inbound_at) ?? "no traffic yet"],
      ],
      err: s.meta_last_error,
    },
    {
      key: "ai",
      title: "Agent engine",
      status: s.ai_status,
      lines: [
        ["Provider", s.ai_provider ?? "lovable"],
        ["Model", s.ai_model ?? "—"],
        ["Last tested", fmt(s.ai_last_tested_at)],
      ],
      err: s.ai_last_error,
    },
  ];
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="mb-3 flex items-center gap-2">
        <Activity className="h-4 w-4 text-primary" />
        <h2 className="font-display text-sm font-semibold">Provider status monitor</h2>
        <span className="text-xs text-muted-foreground">· auto-refreshes every 10s</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.key} className="rounded-lg border bg-background/40 p-3">
            <div className="mb-2 flex items-center justify-between">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t.title}</div>
              <StatusBadge status={t.status} />
            </div>
            <dl className="space-y-1 text-xs">
              {t.lines.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="truncate font-medium">{v}</dd>
                </div>
              ))}
            </dl>
            {t.err && <p className="mt-2 text-[11px] text-destructive break-all whitespace-pre-wrap overflow-hidden">{readableError(t.err)}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================
// Integrations panel: Google Calendar, Outlook Calendar, Meta Messenger
// ============================================================

type ProviderSpec = {
  id: "google_calendar" | "outlook_calendar" | "meta_messenger" | "email_smtp" | "calendly";
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  brandClass: string;
  fields: { key: string; label: string; placeholder?: string; secret?: boolean; hint?: string; type?: string }[];
  webhookPath?: string;
  helpUrl?: string;
  helpLabel?: string;
  helpSteps?: string[];
};

const PROVIDER_SPECS: ProviderSpec[] = [
  {
    id: "google_calendar",
    title: "Google Calendar",
    description: "Two-way sync appointments with the user's Google Calendar.",
    icon: CalendarIcon,
    brandClass: "from-blue-500/15 to-emerald-500/10 text-blue-600",
    fields: [
      { key: "client_id", label: "OAuth Client ID", placeholder: "xxx.apps.googleusercontent.com" },
      { key: "client_secret", label: "OAuth Client Secret", placeholder: "GOCSPX-…", secret: true },
      { key: "calendar_id", label: "Calendar ID", placeholder: "primary", hint: "Leave 'primary' for the default calendar" },
      { key: "refresh_token", label: "OAuth Refresh Token", placeholder: "Paste after completing OAuth", secret: true, hint: "Required to keep access; obtained from Google OAuth playground or your own flow" },
    ],
    webhookPath: "/api/public/integrations/google/callback",
    helpUrl: "https://console.cloud.google.com/apis/credentials",
    helpLabel: "Open Google Cloud Console",
    helpSteps: [
      "Open Google Cloud Console (new tab)",
      "Create or select a project",
      "Enable the Google Calendar API",
      "Create OAuth 2.0 Client credentials (Web application)",
      "Add the redirect URI shown above to Authorized redirect URIs",
      "Copy the Client ID and Client Secret",
      "Paste both back into SML Solutions and complete the OAuth flow",
    ],
  },
  {
    id: "outlook_calendar",
    title: "Outlook Calendar",
    description: "Two-way sync appointments with Microsoft 365 / Outlook calendars.",
    icon: Mail,
    brandClass: "from-sky-500/15 to-indigo-500/10 text-sky-600",
    fields: [
      { key: "client_id", label: "Application (Client) ID", placeholder: "00000000-0000-0000-…" },
      { key: "client_secret", label: "Client Secret Value", placeholder: "Paste from Entra App Registration", secret: true },
      { key: "tenant_id", label: "Tenant ID", placeholder: "common", hint: "'common' for personal + work accounts" },
      { key: "refresh_token", label: "OAuth Refresh Token", placeholder: "Paste after completing OAuth", secret: true },
    ],
    webhookPath: "/api/public/integrations/outlook/callback",
    helpUrl: "https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade",
    helpLabel: "Open Microsoft Entra",
    helpSteps: [
      "Open Microsoft Entra → App registrations (new tab)",
      "Create a new App registration (single or multi-tenant)",
      "Add the redirect URI shown above under Authentication → Web",
      "Generate a Client Secret under Certificates & secrets",
      "Grant Calendars.ReadWrite + offline_access API permissions and admin-consent if required",
      "Copy the Application (Client) ID, Tenant ID and Secret Value",
      "Paste them back into SML Solutions and complete the OAuth flow",
    ],
  },
  {
    id: "meta_messenger",
    title: "Meta Messenger & Instagram DM",
    description: "Receive and reply to Facebook Page messages and Instagram DMs.",
    icon: Instagram,
    brandClass: "from-pink-500/15 to-purple-500/10 text-pink-600",
    fields: [
      { key: "page_id", label: "Facebook Page ID", placeholder: "1234567890" },
      { key: "page_access_token", label: "Page Access Token", placeholder: "EAAG…", secret: true, hint: "Long-lived token from Meta for Developers" },
      { key: "ig_business_account_id", label: "Instagram Business Account ID", placeholder: "Optional — for IG DMs" },
      { key: "verify_token", label: "Webhook Verify Token", placeholder: "Pick any secret string" },
    ],
    webhookPath: "/api/public/integrations/meta/webhook",
    helpUrl: "https://developers.facebook.com/apps",
    helpLabel: "Open Meta for Developers",
    helpSteps: [
      "Create a Meta App at developers.facebook.com/apps (new tab)",
      "Add the Messenger and/or Instagram Messaging product",
      "Connect your Facebook Page and Instagram Business account",
      "Generate a long-lived Page Access Token",
      "Copy your Facebook Page ID and (optional) Instagram Business Account ID",
      "Set a Webhook Verify Token of your choice and paste the webhook URL above into Meta",
      "Paste all credentials back into SML Solutions and press Test connection",
    ],
  },
  {
    id: "calendly",
    title: "Calendly",
    description: "Capture bookings as appointments and auto-qualify leads.",
    icon: CalendarIcon,
    brandClass: "from-indigo-500/15 to-sky-500/10 text-indigo-600",
    fields: [
      { key: "personal_access_token", label: "Personal Access Token", placeholder: "eyJ…", secret: true, hint: "Calendly → Integrations → API & Webhooks → Personal Access Tokens" },
      { key: "webhook_signing_key", label: "Webhook Signing Key", placeholder: "Any random string (e.g. 32-char hex)", secret: true, hint: "We use this to verify webhook calls. Generate once and keep it secret." },
    ],
    webhookPath: "/api/public/webhooks/calendly",
    helpUrl: "https://calendly.com/integrations/api_webhooks",
    helpLabel: "Open Calendly API page",
    helpSteps: [
      "Open Calendly → Integrations → API & Webhooks (new tab)",
      "Create a Personal Access Token and paste it above",
      "Pick any random string as Webhook Signing Key and paste it above",
      "Click 'Save', then 'Test connection'",
      "After it shows Connected, click 'Create webhook' to subscribe Calendly to bookings",
    ],
  },
  // NOTE: email_smtp is intentionally NOT listed here. Email SMTP is the single
  // source of truth and lives only in the Communications tab (EmailSmtpSection).
];

const integrationsOpts = queryOptions({
  queryKey: ["integrations"],
  queryFn: () => listIntegrations(),
  refetchInterval: 15000,
});

function IntegrationsPanel() {
  const { data } = useQuery(integrationsOpts);
  const qc = useQueryClient();
  const save = useServerFn(saveIntegration);
  const test = useServerFn(testIntegration);
  const disc = useServerFn(disconnectIntegration);
  const rows: any[] = data?.integrations ?? [];

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-dashed bg-secondary/30 p-4 text-xs text-muted-foreground">
        <strong className="text-foreground">Optional integrations.</strong> SML Solutions fully works without these.
        Connect when you're ready — credentials are stored encrypted per workspace and never leave the server.
      </div>

      {PROVIDER_SPECS.map((spec) => {
        const row = rows.find((r) => r.provider === spec.id);
        return (
          <IntegrationCard
            key={spec.id}
            spec={spec}
            row={row}
            onSave={async (config) => {
              await save({ data: { provider: spec.id, config } });
              qc.invalidateQueries({ queryKey: ["integrations"] });
              toast.success(`${spec.title} saved`);
            }}
            onTest={async () => {
              const r: any = await test({ data: { provider: spec.id } });
              qc.invalidateQueries({ queryKey: ["integrations"] });
              r?.ok ? toast.success(`${spec.title} connected ✓`) : toast.error(r?.error ?? "Test failed");
            }}
            onDisconnect={async () => {
              await disc({ data: { provider: spec.id } });
              qc.invalidateQueries({ queryKey: ["integrations"] });
              toast.success(`${spec.title} disconnected`);
            }}
          />
        );
      })}
    </div>
  );
}

// Single-source-of-truth Email SMTP card, rendered inside the Communications tab.
const EMAIL_SMTP_SPEC: ProviderSpec = {
  id: "email_smtp",
  title: "Email · SMTP",
  description: "Powers appointment confirmations, reminders, follow-ups, onboarding, completion notifications and admin alerts. Configured once, used everywhere across SML Solutions.",
  icon: Mail,
  brandClass: "from-primary/15 to-primary/5 text-primary",
  fields: [
    { key: "sender_name", label: "Sender Name", placeholder: "SML Solutions Notifications" },
    { key: "sender_email", label: "Sender Email", placeholder: "notify@yourdomain.com" },
    { key: "smtp_host", label: "SMTP Host", placeholder: "smtp.gmail.com" },
    { key: "smtp_port", label: "SMTP Port", placeholder: "587", type: "number", hint: "587 for TLS, 465 for SSL" },
    { key: "smtp_username", label: "SMTP Username", placeholder: "your@email.com" },
    { key: "smtp_password", label: "SMTP Password", placeholder: "App password or SMTP secret", secret: true },
    { key: "encryption", label: "Encryption", placeholder: "tls", hint: "tls or ssl" },
    { key: "test_email", label: "Test Email Address", placeholder: "you@yourdomain.com", hint: "Where the Test Connection email is sent" },
  ],
  helpUrl: "https://support.google.com/mail/answer/185833",
  helpLabel: "Open SMTP help",
  helpSteps: [
    "For Gmail: enable 2-Step Verification and create an App Password",
    "For other providers: find SMTP host, port and credentials in your mailbox settings",
    "Use port 587 with TLS, or 465 with SSL",
    "Paste the values back into SML Solutions and press Test connection",
  ],
};

function EmailSmtpSection() {
  const { data } = useQuery(integrationsOpts);
  const qc = useQueryClient();
  const save = useServerFn(saveIntegration);
  const test = useServerFn(testIntegration);
  const disc = useServerFn(disconnectIntegration);
  const rows: any[] = data?.integrations ?? [];
  const row = rows.find((r) => r.provider === "email_smtp");
  return (
    <IntegrationCard
      spec={EMAIL_SMTP_SPEC}
      row={row}
      onSave={async (config) => {
        await save({ data: { provider: "email_smtp", config } });
        qc.invalidateQueries({ queryKey: ["integrations"] });
        toast.success("Email SMTP saved");
      }}
      onTest={async () => {
        const r: any = await test({ data: { provider: "email_smtp" } });
        qc.invalidateQueries({ queryKey: ["integrations"] });
        r?.ok ? toast.success("Email SMTP connected ✓") : toast.error(r?.error ?? "Test failed");
      }}
      onDisconnect={async () => {
        await disc({ data: { provider: "email_smtp" } });
        qc.invalidateQueries({ queryKey: ["integrations"] });
        toast.success("Email SMTP disconnected");
      }}
    />
  );
}

// Opens the provider's developer console in a brand-new browser tab.
// External consoles (Meta, Google, Microsoft, Twilio) block iframe embedding,
// so we rely on a native <a target="_blank"> click (a real user gesture).
// Avoid window.open + top-level navigation fallback: inside a sandboxed
// preview iframe the fallback navigates the preview itself to the provider
// URL, which then shows "refused to connect".
function CredentialsHelpDialog({
  url, title, label, steps,
}: { url: string; title: string; label: string; steps: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button type="button" className="text-[11px] font-medium text-primary hover:underline">
          Get credentials →
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Get credentials for {title}</DialogTitle>
          <DialogDescription>
            We'll open the developer console in a new browser tab. Follow these steps,
            then paste the values back into SML Solutions.
          </DialogDescription>
        </DialogHeader>
        {steps.length > 0 && (
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground/90">
            {steps.map((s, i) => <li key={i}>{s}</li>)}
          </ol>
        )}
        <div className="rounded-md border bg-muted/40 p-2 text-[11px] text-muted-foreground break-all">
          {url}
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            type="button"
            onClick={() => {
              window.open(url, "_blank", "noopener,noreferrer");
              setOpen(false);
            }}
          >
            {label} ↗
          </Button>

        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function IntegrationCard({
  spec, row, onSave, onTest, onDisconnect,
}: {
  spec: ProviderSpec; row?: any;
  onSave: (cfg: Record<string, any>) => Promise<void>;
  onTest: () => Promise<void>;
  onDisconnect: () => Promise<void>;
}) {
  const cfg = (row?.config ?? {}) as Record<string, any>;
  const [values, setValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const f of spec.fields) {
      if (f.secret) initial[f.key] = "";
      else initial[f.key] = (cfg[f.key] as string) ?? "";
    }
    return initial;
  });
  const [busy, setBusy] = useState<"save" | "test" | "dc" | null>(null);
  const Icon = spec.icon;
  const status = row?.status ?? "pending";
  const webhookUrl = spec.webhookPath && typeof window !== "undefined"
    ? `${window.location.origin}${spec.webhookPath}${spec.id === "calendly" && row?.owner_id ? `?owner=${row.owner_id}` : ""}`
    : "";

  const copy = (t: string) => { navigator.clipboard.writeText(t); toast.success("Copied"); };

  const handleSave = async () => {
    setBusy("save");
    try {
      const payload: Record<string, any> = {};
      for (const f of spec.fields) {
        if (f.secret) {
          if (values[f.key]) payload[f.key] = values[f.key];
        } else {
          payload[f.key] = values[f.key] || null;
        }
      }
      await onSave(payload);
      // clear secret inputs so they don't linger
      const reset: Record<string, string> = { ...values };
      for (const f of spec.fields) if (f.secret) reset[f.key] = "";
      setValues(reset);
    } catch (e: any) { toast.error(e?.message ?? "Save failed"); }
    finally { setBusy(null); }
  };

  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className={cn("flex items-start justify-between gap-3 bg-gradient-to-br p-5", spec.brandClass)}>
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-background/80 p-2 shadow-sm">
            <Icon className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-display text-base font-semibold text-foreground">{spec.title}</h3>
              <StatusBadge status={status} />
            </div>
            <p className="mt-0.5 text-xs text-foreground/70">{spec.description}</p>
            {row?.last_tested_at && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                Last tested {new Date(row.last_tested_at).toLocaleString()}
              </p>
            )}
            {row?.last_error && (
              <p className="mt-1 text-[11px] text-destructive">{row.last_error}</p>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          {spec.fields.map((f) => {
            const isSet = !!cfg[`${f.key}_set`];
            return (
              <Field
                key={f.key}
                label={f.label}
                hint={f.hint ?? (f.secret ? (isSet ? "Saved — leave blank to keep" : "Required") : undefined)}
              >
                <Input
                  type={f.secret ? "password" : (f.type ?? "text")}
                  value={values[f.key]}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  placeholder={f.secret && isSet ? (cfg[f.key] as string) ?? "••••" : f.placeholder}
                />
              </Field>
            );
          })}
        </div>

        {webhookUrl && (
          <div className="rounded-md border border-dashed border-border bg-secondary/40 p-3">
            <div className="mb-1 flex items-center justify-between">
              <div className="text-xs font-medium">
                {spec.id === "meta_messenger" || spec.id === "calendly" ? "Webhook URL" : "OAuth Redirect URI"}
              </div>
              <Button variant="ghost" size="sm" onClick={() => copy(webhookUrl)}>
                <Copy className="h-3 w-3" />Copy
              </Button>
            </div>
            <code className="block break-all text-xs text-muted-foreground">{webhookUrl}</code>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {spec.id === "calendly"
                ? "After saving, create a webhook subscription in Calendly pointing here (we'll auto-append ?owner=… on subscribe). Or use the Webhook URL as-is if subscribing manually — but the per-user version requires the owner query param."
                : `Paste this into your ${spec.title} app configuration.`}
            </p>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button onClick={handleSave} disabled={busy === "save"} className="gradient-brand border-0 text-white">
            {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlugZap className="h-4 w-4" />}
            Save
          </Button>
          {(spec.id === "google_calendar" || spec.id === "outlook_calendar") && (
            <Button
              variant="outline"
              onClick={async () => {
                try {
                  const redirect_uri = `${window.location.origin}${spec.id === "google_calendar" ? "/api/public/integrations/google/callback" : "/api/public/integrations/outlook/callback"}`;
                  const r: any = await startOAuth({ data: { provider: spec.id, redirect_uri } });
                  window.location.href = r.authUrl;
                } catch (e: any) { toast.error(e?.message ?? "OAuth start failed"); }
              }}
            >
              <Plug className="h-4 w-4" />Connect with OAuth
            </Button>
          )}
          <Button variant="outline" onClick={async () => { setBusy("test"); try { await onTest(); } finally { setBusy(null); } }} disabled={busy === "test"}>
            {busy === "test" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCw className="h-4 w-4" />}
            Test connection
          </Button>
          {row && (
            <Button
              variant="outline"
              className="text-destructive hover:text-destructive"
              onClick={async () => { setBusy("dc"); try { await onDisconnect(); } finally { setBusy(null); } }}
              disabled={busy === "dc"}
            >
              {busy === "dc" ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
              Disconnect
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}



function ApiKeysPanel() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["api-keys"], queryFn: () => listApiKeys() });
  const create = useServerFn(createApiKey);
  const revoke = useServerFn(revokeApiKey);
  const [name, setName] = useState("");
  const [newToken, setNewToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleCreate = async () => {
    if (!name.trim()) return toast.error("Name required");
    setBusy(true);
    try {
      const r = await create({ data: { name } });
      setNewToken(r.token); setName("");
      qc.invalidateQueries({ queryKey: ["api-keys"] });
    } catch (e: any) { toast.error(e?.message ?? "Failed"); }
    finally { setBusy(false); }
  };

  return (
    <div className="rounded-xl border bg-card p-6 space-y-4">
      <div>
        <h2 className="font-display text-lg font-semibold flex items-center gap-2"><KeyRound className="h-5 w-5 text-primary" />API Keys</h2>
        <p className="text-sm text-muted-foreground">Connect a website, accounting software or another system. Send the key in the <code className="rounded bg-secondary px-1">X-API-Key</code> header. Add leads with <code className="rounded bg-secondary px-1">POST /api/public/v1/leads</code>. Accounting software reads invoices with <code className="rounded bg-secondary px-1">GET /api/public/v1/invoices</code> and reports its invoice number, issued, rejected or paid with <code className="rounded bg-secondary px-1">POST</code> on the same address.</p>
      </div>

      {newToken && (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3">
          <div className="text-xs font-medium text-amber-700 mb-1">Copy this key now — it won't be shown again</div>
          <div className="flex items-center gap-2">
            <code className="flex-1 overflow-x-auto rounded bg-background px-2 py-1 text-xs">{newToken}</code>
            <Button size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(newToken); toast.success("Copied"); }}><Copy className="h-3 w-3" /></Button>
            <Button size="sm" variant="ghost" onClick={() => setNewToken(null)}>Dismiss</Button>
          </div>
        </div>
      )}

      <div className="flex gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Key name e.g. Website form" />
        <Button onClick={handleCreate} disabled={busy} className="gradient-brand border-0 text-white">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plug className="h-4 w-4" />} Create
        </Button>
      </div>

      <div className="space-y-2">
        {list.data?.keys.length === 0 && <p className="text-xs text-muted-foreground">No keys yet.</p>}
        {list.data?.keys.map((k: any) => (
          <div key={k.id} className="flex items-center justify-between rounded border p-3">
            <div className="min-w-0">
              <div className="font-medium text-sm flex items-center gap-2">
                {k.name}
                {!k.is_active && <Badge variant="outline" className="text-xs">Revoked</Badge>}
              </div>
              <div className="text-xs text-muted-foreground"><code>{k.key_prefix}…</code> · created {new Date(k.created_at).toLocaleDateString()} · {k.last_used_at ? `used ${new Date(k.last_used_at).toLocaleString()}` : "never used"}</div>
            </div>
            {k.is_active && (
              <Button size="sm" variant="ghost" onClick={async () => {
                if (!confirm("Revoke this key?")) return;
                await revoke({ data: { id: k.id } });
                qc.invalidateQueries({ queryKey: ["api-keys"] });
              }}><Trash2 className="h-4 w-4 text-destructive" /></Button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

const HOOK_EVENTS = ["lead.created", "lead.qualified", "lead.stage_changed", "lead.won", "invoice.sent", "invoice.paid"];

function WebhooksPanel() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["webhooks"], queryFn: () => listWebhooks(), refetchInterval: 8000 });
  return (
    <div className="space-y-4">
      <LeadWebhookCard />
      <WebhooksPanelBody list={list} qc={qc} />
    </div>
  );
}

function LeadWebhookCard() {
  const qc = useQueryClient();
  const wh = useQuery({ queryKey: ["workspace-webhook"], queryFn: () => getWorkspaceWebhook() });
  const rotate = useServerFn(rotateWorkspaceWebhook);
  const [busy, setBusy] = useState(false);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const url = wh.data ? `${origin}/api/public/workspaces/${wh.data.workspace_id}/lead-webhook` : "";
  const example = wh.data
    ? `curl -X POST "${url}" \\\n  -H "Content-Type: application/json" \\\n  -H "X-Webhook-Token: ${wh.data.token}" \\\n  -d '{"name":"Jane Doe","phone":"+971555555","email":"jane@example.com","company":"Acme","service":"Renovation","source":"website"}'`
    : "";
  const onRotate = async () => {
    if (!confirm("Rotate token? Existing integrations using the old token will stop working.")) return;
    setBusy(true);
    try { await rotate(); qc.invalidateQueries({ queryKey: ["workspace-webhook"] }); toast.success("Token rotated"); }
    catch (e: any) { toast.error(e?.message ?? "Failed"); }
    finally { setBusy(false); }
  };
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="mb-2 flex items-center justify-between">
        <div>
          <h3 className="font-display text-base font-semibold">Website Lead Webhook</h3>
          <p className="text-xs text-muted-foreground">Per-workspace endpoint for website forms. Tenant-isolated by secret token.</p>
        </div>
        <Button variant="outline" size="sm" disabled={busy} onClick={onRotate}>Rotate token</Button>
      </div>
      {wh.isLoading && <div className="text-xs text-muted-foreground">Loading…</div>}
      {wh.data && (
        <div className="space-y-2 text-xs">
          <div><Label className="text-[10px] uppercase">Endpoint URL</Label><Input readOnly value={url} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} /></div>
          <div><Label className="text-[10px] uppercase">Secret token</Label><Input readOnly value={wh.data.token} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} /></div>
          <details><summary className="cursor-pointer text-muted-foreground">Example request</summary><pre className="mt-2 overflow-x-auto rounded bg-muted p-2 text-[11px]">{example}</pre></details>
        </div>
      )}
    </div>
  );
}

function WebhooksPanelBody({ list, qc }: { list: any; qc: any }) {
  const save = useServerFn(saveWebhook);
  const del = useServerFn(deleteWebhook);
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);

  const handleAdd = async () => {
    if (!url.startsWith("http")) return toast.error("Valid URL required");
    setBusy(true);
    try {
      const r: any = await save({ data: { url, events: events as any, is_active: true } });
      if (r?.secret) setSecret(r.secret);
      setUrl(""); setEvents([]);
      qc.invalidateQueries({ queryKey: ["webhooks"] });
    } catch (e: any) { toast.error(e?.message ?? "Failed"); }
    finally { setBusy(false); }
  };



  const toggle = (e: string) => setEvents(events.includes(e) ? events.filter(x => x !== e) : [...events, e]);

  return (
    <div className="rounded-xl border bg-card p-6 space-y-4">
      <div>
        <h2 className="font-display text-lg font-semibold flex items-center gap-2"><Webhook className="h-5 w-5 text-primary" />Outgoing Webhooks</h2>
        <p className="text-sm text-muted-foreground">POST signed JSON to your URL on CRM events. Header: <code className="rounded bg-secondary px-1">X-Lovable-Signature</code> = HMAC-SHA256(secret, body).</p>
      </div>

      {secret && (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3">
          <div className="text-xs font-medium text-amber-700 mb-1">Signing secret — copy it now</div>
          <div className="flex items-center gap-2">
            <code className="flex-1 overflow-x-auto rounded bg-background px-2 py-1 text-xs">{secret}</code>
            <Button size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(secret); toast.success("Copied"); }}><Copy className="h-3 w-3" /></Button>
            <Button size="sm" variant="ghost" onClick={() => setSecret(null)}>Dismiss</Button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://yourapp.com/webhooks/sml" />
        <div className="flex flex-wrap gap-2">
          {HOOK_EVENTS.map(e => (
            <button key={e} onClick={() => toggle(e)} className={cn("rounded border px-2 py-1 text-xs", events.includes(e) ? "border-primary bg-primary/10 text-primary" : "border-border")}>{e}</button>
          ))}
        </div>
        <Button onClick={handleAdd} disabled={busy} className="gradient-brand border-0 text-white">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plug className="h-4 w-4" />} Add endpoint
        </Button>
      </div>

      <div className="space-y-2">
        {list.data?.webhooks.length === 0 && <p className="text-xs text-muted-foreground">No endpoints yet.</p>}
        {list.data?.webhooks.map((w: any) => (
          <div key={w.id} className="rounded border p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{w.url}</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {(w.events?.length ? w.events : ["all events"]).map((e: string) => <Badge key={e} variant="outline" className="text-xs">{e}</Badge>)}
                </div>
              </div>
              <Button size="sm" variant="ghost" onClick={async () => {
                if (!confirm("Delete endpoint?")) return;
                await del({ data: { id: w.id } });
                qc.invalidateQueries({ queryKey: ["webhooks"] });
              }}><Trash2 className="h-4 w-4 text-destructive" /></Button>
            </div>
          </div>
        ))}
      </div>

      {(list.data?.deliveries.length ?? 0) > 0 && (
        <div>
          <h3 className="text-sm font-medium mb-2">Recent deliveries</h3>
          <div className="space-y-1 max-h-60 overflow-y-auto">
            {list.data!.deliveries.map((d: any) => (
              <div key={d.id} className="flex items-center justify-between text-xs rounded border bg-background px-2 py-1">
                <span className="truncate">{d.event}</span>
                <span className={cn("font-mono", d.status === "success" ? "text-success" : "text-destructive")}>{d.response_code ?? d.status}</span>
                <span className="text-muted-foreground">{new Date(d.created_at).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// Connection Health panel — aggregate provider/integration status
// ============================================================
const healthOpts = queryOptions({
  queryKey: ["integration-health"],
  queryFn: () => getIntegrationHealth(),
  refetchInterval: 15000,
});

function HealthPanel() {
  const { data, isLoading, refetch, isFetching } = useQuery(healthOpts);
  const rows = data?.rows ?? [];
  const connected = rows.filter((r) => r.connected).length;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-xl border bg-card p-4">
        <div>
          <div className="flex items-center gap-2">
            <HeartPulse className="h-4 w-4 text-primary" />
            <h2 className="font-display text-base font-semibold">Connection Health</h2>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {isLoading ? "Loading…" : `${connected} of ${rows.length} channels connected · auto-refreshes every 15s`}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
          {isFetching ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCw className="h-3 w-3" />} Refresh
        </Button>
      </div>
      {rows.length === 0 && !isLoading && (
        <div className="rounded-xl border border-dashed bg-secondary/30 p-6 text-center text-sm text-muted-foreground">
          No providers configured yet. Connect WhatsApp, Calendar or Messenger to see health here.
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {rows.map((r) => (
          <div key={`${r.provider}-${r.label}`} className="rounded-xl border bg-card p-4">
            <div className="mb-2 flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-semibold capitalize">{r.label}</div>
                <div className="text-[11px] text-muted-foreground">{r.provider}</div>
              </div>
              <StatusBadge status={r.connected ? r.status : "pending"} />
            </div>
            <dl className="space-y-1 text-xs">
              <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Last tested</dt><dd className="truncate font-medium">{r.last_tested_at ? new Date(r.last_tested_at).toLocaleString() : "—"}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Last inbound</dt><dd className="truncate font-medium">{r.last_inbound_at ? new Date(r.last_inbound_at).toLocaleString() : "—"}</dd></div>
            </dl>
            {r.last_error && <p className="mt-2 text-[11px] text-destructive break-all">{r.last_error}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================
// Notification Preferences panel
// ============================================================
const businessOpts = queryOptions({ queryKey: ["business-profile"], queryFn: () => getBusinessProfile() });

const PREF_ROWS: { key: string; label: string; desc: string }[] = [
  { key: "email_new_lead", label: "Email me on new leads", desc: "When a new contact arrives from any channel" },
  { key: "email_hot_lead", label: "Email me on hot leads", desc: "When the Agent qualifies a contact as hot or high-intent" },
  { key: "email_appointment", label: "Email me on appointments", desc: "When an appointment is booked, rescheduled or cancelled" },
  { key: "email_escalation", label: "Email me on escalations", desc: "When the Agent escalates a conversation to a human" },
  { key: "inapp_all", label: "In-app notifications", desc: "Show all events in the notification bell" },
];

function NotificationsPanel() {
  const { data, isLoading } = useQuery(businessOpts);
  const qc = useQueryClient();
  const save = useServerFn(saveBusinessProfile);
  const testHook = useServerFn(testEscalationWebhook);
  const profile: any = data?.profile ?? {};
  const [prefs, setPrefs] = useState<Record<string, boolean>>({});
  const [webhook, setWebhook] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [taxRate, setTaxRate] = useState<number>(0);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<null | { ok: boolean; status: number; statusText: string; ms: number; responsePreview: string }>(null);

  useMemo(() => {
    if (data?.profile) {
      const p = (data.profile as any).notification_prefs ?? {};
      setPrefs({
        email_new_lead: p.email_new_lead ?? true,
        email_hot_lead: p.email_hot_lead ?? true,
        email_appointment: p.email_appointment ?? true,
        email_escalation: p.email_escalation ?? true,
        inapp_all: p.inapp_all ?? true,
      });
      setWebhook((data.profile as any).escalation_webhook_url ?? "");
      setCurrency((data.profile as any).default_currency ?? "USD");
      setTaxRate(Number((data.profile as any).default_tax_rate ?? 0));
    }
  }, [data?.profile]);

  const persist = async () => {
    setSaving(true);
    try {
      await save({ data: {
        business_name: profile.business_name ?? null,
        industry: profile.industry ?? null,
        tagline: profile.tagline ?? null,
        description: profile.description ?? null,
        services: profile.services ?? null,
        pricing: profile.pricing ?? null,
        faqs: profile.faqs ?? null,
        working_hours: profile.working_hours ?? null,
        timezone: profile.timezone ?? null,
        support_email: profile.support_email ?? null,
        phone: profile.phone ?? null,
        website: profile.website ?? null,
        social_links: profile.social_links ?? {},
        ai_tone: profile.ai_tone ?? "friendly",
        ai_language: profile.ai_language ?? "English",
        ai_greeting: profile.ai_greeting ?? null,
        ai_sales_style: profile.ai_sales_style ?? "consultative",
        ai_response_style: profile.ai_response_style ?? "concise",
        ai_forbidden_topics: profile.ai_forbidden_topics ?? null,
        ai_extra_instructions: profile.ai_extra_instructions ?? null,
        notification_prefs: prefs,
        escalation_webhook_url: webhook || null,
        default_currency: (currency || "USD").toUpperCase(),
        default_tax_rate: Number.isFinite(taxRate) ? taxRate : 0,
      }});
      qc.invalidateQueries({ queryKey: ["business-profile"] });
      toast.success("Preferences saved");
    } catch (e: any) {
      toast.error(e?.message ?? "Save failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 rounded-xl border bg-card p-6">
      <div className="flex items-center gap-2">
        <Bell className="h-5 w-5 text-primary" />
        <h2 className="font-display text-lg font-semibold">Notification preferences</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        Choose which events should ping you by email or in the notification bell. Email channels require SMTP configured in the Communications tab.
      </p>
      {isLoading ? (
        <div className="py-6 text-center text-sm text-muted-foreground"><Loader2 className="mx-auto h-4 w-4 animate-spin" /></div>
      ) : (
        <>
          <div className="divide-y divide-border rounded-md border">
            {PREF_ROWS.map((r) => (
              <div key={r.key} className="flex items-center justify-between gap-4 p-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium">{r.label}</div>
                  <div className="text-xs text-muted-foreground">{r.desc}</div>
                </div>
                <Switch
                  checked={!!prefs[r.key]}
                  onCheckedChange={(v) => setPrefs((p) => ({ ...p, [r.key]: v }))}
                />
              </div>
            ))}
          </div>

          <div className="space-y-2 rounded-md border p-4">
            <div className="flex items-center gap-2 text-sm font-medium">
              SLA escalation digest
              <span className="rounded-full border px-2 py-0.5 text-[10px] font-normal uppercase tracking-wide text-muted-foreground">Optional</span>
            </div>
            <div className="text-xs text-muted-foreground">
              SML Solutions already sends escalation alerts via the <strong>in-app notification center</strong>, <strong>email</strong>, and <strong>WhatsApp</strong>. This webhook is only needed if you also want a copy posted to Slack, Teams or Zapier. Leave blank to skip.
            </div>

            <div className="flex gap-2">
              <Input
                type="url"
                placeholder="https://hooks.slack.com/services/..."
                value={webhook}
                onChange={(e) => { setWebhook(e.target.value); setTestResult(null); }}
              />
              <Button
                type="button"
                variant="outline"
                disabled={testing || !webhook || !/^https?:\/\//i.test(webhook)}
                onClick={async () => {
                  setTesting(true);
                  setTestResult(null);
                  try {
                    const r: any = await testHook({ data: { url: webhook } });
                    setTestResult(r);
                    if (r.ok) toast.success(`Webhook OK (${r.status} • ${r.ms}ms)`);
                    else toast.error(`Webhook failed: ${r.status || ""} ${r.statusText || ""}`.trim());
                  } catch (e: any) {
                    setTestResult({ ok: false, status: 0, statusText: "Error", ms: 0, responsePreview: e?.message ?? "Failed" });
                    toast.error(e?.message ?? "Test failed");
                  } finally {
                    setTesting(false);
                  }
                }}
              >
                {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : "Test"}
              </Button>
            </div>
            {testResult && (
              <div className={`rounded-md border p-3 text-xs ${testResult.ok ? "border-green-500/40 bg-green-500/5" : "border-destructive/40 bg-destructive/5"}`}>
                <div className="flex items-center justify-between gap-2 font-medium">
                  <span>{testResult.ok ? "✅ Delivered" : "❌ Failed"} — HTTP {testResult.status || "—"} {testResult.statusText}</span>
                  <span className="text-muted-foreground">{testResult.ms}ms</span>
                </div>
                {testResult.responsePreview && (
                  <pre className="mt-2 max-h-24 overflow-auto whitespace-pre-wrap break-all text-muted-foreground">{testResult.responsePreview}</pre>
                )}
                {testResult.ok && <div className="mt-1 text-muted-foreground">Check your Slack/Teams channel — a test message should have arrived.</div>}
              </div>
            )}
          </div>

          <div className="grid gap-3 rounded-md border p-4 sm:grid-cols-2">
            <div className="space-y-1">
              <div className="text-sm font-medium">Default currency</div>
              <div className="text-xs text-muted-foreground">Used on new invoices & proposals.</div>
              <Input value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} maxLength={8} />
            </div>
            <div className="space-y-1">
              <div className="text-sm font-medium">Default tax rate (%)</div>
              <div className="text-xs text-muted-foreground">Applied as a default on new deals.</div>
              <Input type="number" min={0} max={100} step="0.1" value={taxRate} onChange={(e) => setTaxRate(Number(e.target.value))} />
            </div>
          </div>
        </>
      )}
      <div className="flex justify-end">
        <Button onClick={persist} disabled={saving} className="gradient-brand border-0 text-white">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlugZap className="h-4 w-4" />}
          Save preferences
        </Button>
      </div>
    </div>
  );
}

const CHANNEL_LABELS: Record<string, string> = {
  meta_whatsapp: "WhatsApp · Meta",
  twilio_whatsapp: "WhatsApp · Twilio",
  twilio_sms: "SMS · Twilio",
  email: "Email",
};

function ChannelToggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 rounded-lg border bg-background/40 p-3 text-sm">
      <span className="font-medium">{label}</span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

function RoutingPanel({
  mode, setMode, priority, setPriority, autoFailover, setAutoFailover, maxRetry, setMaxRetry, onSave, saving,
}: {
  mode: "parallel" | "failover";
  setMode: (v: "parallel" | "failover") => void;
  priority: string[];
  setPriority: (v: any) => void;
  autoFailover: boolean;
  setAutoFailover: (v: boolean) => void;
  maxRetry: number;
  setMaxRetry: (v: number) => void;
  onSave: () => void;
  saving: boolean;
}) {
  const move = (i: number, dir: -1 | 1) => {
    const next = [...priority];
    const j = i + dir;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    setPriority(next);
  };
  return (
    <div className="rounded-xl border bg-card p-5 space-y-4">
      <div className="flex items-center gap-2">
        <Activity className="h-4 w-4 text-primary" />
        <h3 className="font-display text-base font-semibold">Advanced routing</h3>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <label className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${mode === "parallel" ? "border-primary bg-primary/5" : "bg-background/40"}`}>
          <input type="radio" name="routing-mode" checked={mode === "parallel"} onChange={() => setMode("parallel")} className="mt-1" />
          <div>
            <div className="text-sm font-medium">Parallel multi-channel (default)</div>
            <div className="text-xs text-muted-foreground">Send via every enabled & configured channel independently. Recommended.</div>
          </div>
        </label>
        <label className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${mode === "failover" ? "border-primary bg-primary/5" : "bg-background/40"}`}>
          <input type="radio" name="routing-mode" checked={mode === "failover"} onChange={() => setMode("failover")} className="mt-1" />
          <div>
            <div className="text-sm font-medium">Priority failover</div>
            <div className="text-xs text-muted-foreground">Try one channel at a time in the order below. Falls back on failure.</div>
          </div>
        </label>
      </div>

      {mode === "failover" && (
        <>
          <p className="text-xs text-muted-foreground">Order channels (top first). Disabled channels are skipped.</p>
          <div className="space-y-2">
            {priority.map((ch, i) => (
              <div key={ch} className="flex items-center justify-between rounded-md border bg-background/40 p-2 text-sm">
                <div className="flex items-center gap-3">
                  <span className="grid h-6 w-6 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{i + 1}</span>
                  <span className="font-medium">{CHANNEL_LABELS[ch] ?? ch}</span>
                </div>
                <div className="flex gap-1">
                  <Button variant="ghost" size="sm" onClick={() => move(i, -1)} disabled={i === 0}>↑</Button>
                  <Button variant="ghost" size="sm" onClick={() => move(i, 1)} disabled={i === priority.length - 1}>↓</Button>
                </div>
              </div>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between rounded-lg border bg-muted/30 p-3">
              <div>
                <div className="text-sm font-medium">Auto-failover</div>
                <div className="text-xs text-muted-foreground">Try next channel on delivery failure.</div>
              </div>
              <Switch checked={autoFailover} onCheckedChange={setAutoFailover} />
            </div>
            <div className="rounded-lg border bg-muted/30 p-3">
              <Label className="text-xs font-medium">Max retry attempts per channel</Label>
              <Input
                type="number" min={1} max={5}
                value={maxRetry}
                onChange={(e) => setMaxRetry(Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
                className="mt-1"
              />
            </div>
          </div>
        </>
      )}

      <Button onClick={onSave} disabled={saving} className="gradient-brand border-0 text-white">
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlugZap className="h-4 w-4" />}
        Save routing
      </Button>
    </div>
  );
}

const deliveryLogsOpts = queryOptions({
  queryKey: ["delivery-logs"],
  queryFn: () => getDeliveryLogs(),
  refetchInterval: 8000,
});

function DeliveryLogsPanel() {
  const { data, refetch, isFetching } = useQuery(deliveryLogsOpts);
  const logs = (data?.logs ?? []) as any[];
  return (
    <div className="rounded-xl border bg-card">
      <div className="flex items-center justify-between border-b p-4">
        <div>
          <h3 className="font-display text-base font-semibold">Delivery logs</h3>
          <p className="text-xs text-muted-foreground">Every send attempt across channels · last 100</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
          {isFetching ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCw className="h-3 w-3" />} Refresh
        </Button>
      </div>
      <div className="max-h-[360px] overflow-auto">
        {logs.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted-foreground">No delivery attempts yet.</div>
        ) : (
          <table className="w-full text-xs">
            <thead className="bg-muted/40 text-left">
              <tr>
                <th className="px-3 py-2">Time</th>
                <th className="px-3 py-2">Channel</th>
                <th className="px-3 py-2">To</th>
                <th className="px-3 py-2">Try</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Error</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id} className="border-t border-border/60">
                  <td className="px-3 py-1.5 text-muted-foreground">{new Date(l.created_at).toLocaleTimeString()}</td>
                  <td className="px-3 py-1.5">{CHANNEL_LABELS[l.channel] ?? l.channel}</td>
                  <td className="px-3 py-1.5 font-mono">{l.to_address}</td>
                  <td className="px-3 py-1.5">{l.attempt}</td>
                  <td className="px-3 py-1.5">
                    <Badge variant="outline" className={cn(
                      l.status === "sent" ? "border-success/40 text-success"
                      : l.status === "failed" ? "border-destructive/40 text-destructive"
                      : "border-amber-500/40 text-amber-600",
                    )}>{l.status}</Badge>
                  </td>
                  <td className="px-3 py-1.5 text-destructive/80">{l.error ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}


// Consolidated step-by-step credential guide for every connectable service.
// All "Get credentials" walkthroughs that used to live as inline dialogs in
// the Communications and Integrations cards now live here in one place.
type SetupGuide = {
  id: string;
  title: string;
  category: "Communications" | "Integrations";
  tabTarget: "providers" | "integrations";
  url: string;
  urlLabel: string;
  steps: string[];
};

const SETUP_GUIDES: SetupGuide[] = [
  {
    id: "meta_wa",
    title: "WhatsApp · Meta Cloud API",
    category: "Communications",
    tabTarget: "providers",
    url: "https://developers.facebook.com/apps/",
    urlLabel: "Open Meta for Developers",
    steps: [
      "Create or open an app at developers.facebook.com/apps",
      "Add the WhatsApp product to your app",
      "In WhatsApp → API Setup, copy the Phone Number ID and WhatsApp Business Account ID",
      "Generate a permanent System User Access Token with whatsapp_business_messaging + whatsapp_business_management",
      "Set a Webhook Verify Token of your choice and paste the webhook URL shown in Communications into Meta",
      "Paste all values back into Communications → WhatsApp · Meta and press Test connection",
    ],
  },
  {
    id: "twilio_wa",
    title: "WhatsApp · Twilio",
    category: "Communications",
    tabTarget: "providers",
    url: "https://console.twilio.com/",
    urlLabel: "Open Twilio Console",
    steps: [
      "Sign in to console.twilio.com",
      "Go to Messaging → Try it out → Send a WhatsApp message (sandbox) OR provision a WhatsApp-enabled sender",
      "Copy the Account SID and an Auth Token (or restricted API Key with Messaging scope)",
      "Copy your WhatsApp sender number (e.g. +14155238886 for the sandbox)",
      "Paste all three values into Communications → WhatsApp · Twilio and press Test connection",
    ],
  },
  {
    id: "twilio_sms",
    title: "SMS · Twilio",
    category: "Communications",
    tabTarget: "providers",
    url: "https://console.twilio.com/",
    urlLabel: "Open Twilio Console",
    steps: [
      "Sign in to console.twilio.com",
      "Copy your Account SID from the dashboard",
      "Create an Auth Token or restricted API Key with Messaging permissions",
      "Buy or pick an SMS-capable phone number under Phone Numbers → Active numbers",
      "Enable SMS Pumping Protection and review SMS Geo Permissions before going live",
      "Paste Account SID, Auth Token and sender number into Communications → SMS · Twilio",
    ],
  },
  {
    id: "google_calendar",
    title: "Google Calendar",
    category: "Integrations",
    tabTarget: "integrations",
    url: "https://console.cloud.google.com/apis/credentials",
    urlLabel: "Open Google Cloud Console",
    steps: [
      "Open Google Cloud Console and create or select a project",
      "Enable the Google Calendar API",
      "Create OAuth 2.0 Client credentials (Web application)",
      "Add the redirect URI shown in Integrations to Authorized redirect URIs",
      "Copy the Client ID and Client Secret",
      "Paste both into Integrations → Google Calendar and complete the OAuth flow",
    ],
  },
  {
    id: "outlook_calendar",
    title: "Outlook Calendar",
    category: "Integrations",
    tabTarget: "integrations",
    url: "https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade",
    urlLabel: "Open Microsoft Entra",
    steps: [
      "Open Microsoft Entra → App registrations",
      "Create a new App registration (single or multi-tenant)",
      "Add the redirect URI shown in Integrations under Authentication → Web",
      "Generate a Client Secret under Certificates & secrets",
      "Grant Calendars.ReadWrite + offline_access API permissions and admin-consent if required",
      "Paste Application (Client) ID, Tenant ID and Secret Value into Integrations → Outlook Calendar",
    ],
  },
  {
    id: "meta_messenger",
    title: "Meta Messenger & Instagram DM",
    category: "Integrations",
    tabTarget: "integrations",
    url: "https://developers.facebook.com/apps",
    urlLabel: "Open Meta for Developers",
    steps: [
      "Create a Meta App at developers.facebook.com/apps",
      "Add the Messenger and/or Instagram Messaging product",
      "Connect your Facebook Page and Instagram Business account",
      "Generate a long-lived Page Access Token",
      "Set a Webhook Verify Token and paste the webhook URL from Integrations into Meta",
      "Paste credentials into Integrations → Meta Messenger and press Test",
    ],
  },
  {
    id: "calendly",
    title: "Calendly",
    category: "Integrations",
    tabTarget: "integrations",
    url: "https://calendly.com/integrations/api_webhooks",
    urlLabel: "Open Calendly API page",
    steps: [
      "Open Calendly → Integrations → API & Webhooks",
      "Create a Personal Access Token",
      "Pick any random string as Webhook Signing Key",
      "Paste both into Integrations → Calendly, Save, then Test connection",
      "After it shows Connected, click 'Create webhook' to subscribe Calendly to bookings",
    ],
  },
];

function SetupGuidePanel({ onJump }: { onJump: (tab: string) => void }) {
  const groups: SetupGuide["category"][] = ["Communications", "Integrations"];
  return (
    <div className="space-y-4">
      <div className="rounded-xl border bg-card p-5">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-primary" />
          <h3 className="font-display text-base font-semibold">Setup Guide</h3>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Step-by-step credential walkthroughs for every channel and integration. Open the provider console, follow the steps, then jump to the matching tab to paste your values.
        </p>
      </div>

      {groups.map((cat) => (
        <div key={cat} className="rounded-xl border bg-card p-4">
          <div className="mb-2 flex items-center justify-between">
            <h4 className="text-sm font-semibold">{cat}</h4>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onJump(cat === "Communications" ? "providers" : "integrations")}
            >
              Go to {cat} <ChevronRight className="ml-1 h-3.5 w-3.5" />
            </Button>
          </div>
          <Accordion type="multiple" className="w-full">
            {SETUP_GUIDES.filter((g) => g.category === cat).map((g) => (
              <AccordionItem key={g.id} value={g.id}>
                <AccordionTrigger className="text-sm">{g.title}</AccordionTrigger>
                <AccordionContent>
                  <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground/90">
                    {g.steps.map((s, i) => <li key={i}>{s}</li>)}
                  </ol>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => window.open(g.url, "_blank", "noopener,noreferrer")}
                    >
                      <ExternalLink className="mr-2 h-3.5 w-3.5" />
                      {g.urlLabel}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => onJump(g.tabTarget)}>
                      Paste credentials in {cat} <ChevronRight className="ml-1 h-3.5 w-3.5" />
                    </Button>
                  </div>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      ))}
    </div>
  );
}
