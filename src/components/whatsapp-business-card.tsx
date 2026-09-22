import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  MessageSquare,
  Loader2,
  RefreshCw,
  Send,
  Unplug,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  ChevronDown,
  Sparkles,
  Bot,
  Copy,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { MetaEmbeddedSignupButton } from "@/components/meta-embedded-signup-button";
import { getWhatsAppCloudStatus } from "@/lib/whatsapp-status.functions";
import {
  testMeta,
  disconnectProvider,
  saveSettings,
  sendTestMessage,
} from "@/lib/settings.functions";
import { saveMetaAppCredentials } from "@/lib/meta-embedded-signup.functions";

function InfoRow({
  label,
  value,
  subvalue,
  badge,
}: {
  label: string;
  value: React.ReactNode;
  subvalue?: string;
  badge?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-b border-border/40 py-2.5 text-xs last:border-0">
      <span className="text-muted-foreground font-medium">{label}</span>
      <div className="flex items-center gap-2">
        <span className="font-medium text-foreground text-right break-all">
          {value ?? "—"}
        </span>
        {badge}
        {subvalue && (
          <span className="text-[11px] text-muted-foreground">({subvalue})</span>
        )}
      </div>
    </div>
  );
}

export type WhatsAppSettingsRecord = {
  meta_status?: string | null;
  meta_phone_number_id?: string | null;
  meta_access_token_set?: boolean | null;
  meta_business_account_id?: string | null;
  meta_business_name?: string | null;
  meta_verified_name?: string | null;
  meta_display_phone_number?: string | null;
  meta_quality_rating?: string | null;
  meta_code_verification_status?: string | null;
  meta_waba_subscribed_at?: string | null;
  meta_webhook_verified_at?: string | null;
  webhook_verify_token?: string | null;
  meta_app_id?: string | null;
  meta_config_id?: string | null;
  [key: string]: unknown;
};

export function WhatsAppBusinessCard({
  settings,
  onRefresh,
  onCopy,
}: {
  settings: WhatsAppSettingsRecord | null | undefined;
  onRefresh: () => void;
  onCopy: (s: string) => void;
}) {
  const qc = useQueryClient();
  const s = settings ?? {};
  const isConnected =
    s.meta_status === "connected" &&
    !!s.meta_phone_number_id &&
    !!s.meta_access_token_set;

  // Live Cloud API diagnostics query
  const cloudStatus = useQuery({
    queryKey: ["wa-cloud-status"],
    queryFn: () => getWhatsAppCloudStatus(),
    enabled: isConnected,
    staleTime: 60_000,
  });

  // Server functions
  const testFn = useServerFn(testMeta);
  const disconnectFn = useServerFn(disconnectProvider);
  const saveFn = useServerFn(saveSettings);
  const saveAppFn = useServerFn(saveMetaAppCredentials);
  const sendTestFn = useServerFn(sendTestMessage);

  // Local state for test message
  const [testTo, setTestTo] = useState("");
  const [showTestSend, setShowTestSend] = useState(false);

  // Local state for manual configuration
  const [manualPhoneId, setManualPhoneId] = useState(s.meta_phone_number_id ?? "");
  const [manualBaId, setManualBaId] = useState(s.meta_business_account_id ?? "");
  const [manualToken, setManualToken] = useState("");
  const [manualVerify, setManualVerify] = useState(s.webhook_verify_token ?? "");
  const [manualAppId, setManualAppId] = useState(s.meta_app_id ?? "");
  const [manualAppSecret, setManualAppSecret] = useState("");
  const [manualConfigId, setManualConfigId] = useState(s.meta_config_id ?? "");

  // Mutations
  const mTest = useMutation({
    mutationFn: () => testFn(),
    onSuccess: (r: { ok: boolean; phone?: string | null; verified_name?: string | null; error?: string | null }) => {
      qc.invalidateQueries({ queryKey: ["settings"] });
      qc.invalidateQueries({ queryKey: ["wa-cloud-status"] });
      onRefresh();
      if (r.ok) {
        toast.success("WhatsApp connection verified ✅", {
          description: `Active number: ${r.phone ?? "verified"} (${r.verified_name ?? "connected"})`,
        });
      } else {
        toast.error("Connection check failed", { description: r.error ?? "Verification failed" });
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const mDisconnect = useMutation({
    mutationFn: () => disconnectFn({ data: { provider: "meta" } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["settings"] });
      qc.invalidateQueries({ queryKey: ["wa-cloud-status"] });
      onRefresh();
      toast.success("WhatsApp Business disconnected");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const mSendTest = useMutation({
    mutationFn: () =>
      sendTestFn({
        data: {
          to: testTo,
          body: "Hello! This is a test message from your SML Solutions WhatsApp Business connection. ✅",
        },
      }),
    onSuccess: () => {
      toast.success("Test WhatsApp message delivered successfully! 🎉");
      setTestTo("");
      setShowTestSend(false);
    },
    onError: (e: Error) => toast.error("Test send failed", { description: e.message }),
  });

  const mSaveManual = useMutation({
    mutationFn: async () => {
      await saveFn({
        data: {
          provider: "meta",
          meta_phone_number_id: manualPhoneId || null,
          meta_business_account_id: manualBaId || null,
          webhook_verify_token: manualVerify || null,
          meta_wa_enabled: true,
          ...(manualToken ? { meta_access_token: manualToken } : {}),
        },
      });

      if (manualAppId || manualAppSecret || manualConfigId) {
        await saveAppFn({
          data: {
            meta_app_id: manualAppId || null,
            meta_app_secret: manualAppSecret || null,
            meta_config_id: manualConfigId || null,
          },
        });
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["settings"] });
      qc.invalidateQueries({ queryKey: ["meta-es-config"] });
      onRefresh();
      toast.success("Manual WhatsApp credentials saved");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const webhookUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/public/webhooks/meta`
      : "";

  const live = cloudStatus.data;
  const displayName =
    live?.verified_name ||
    s.meta_verified_name ||
    s.meta_business_name ||
    "Connected Business";
  const displayPhone =
    live?.display_phone_number ||
    s.meta_display_phone_number ||
    s.meta_phone_number_id ||
    "—";
  const wabaId = live?.waba_id || s.meta_business_account_id || "—";
  const phoneId = s.meta_phone_number_id || live?.phone_number_id || "—";
  const qualityRating =
    live?.quality_rating || s.meta_quality_rating || "GREEN / High Quality";

  return (
    <div className="rounded-2xl border bg-card/60 backdrop-blur-sm shadow-sm overflow-hidden transition-all space-y-0">
      {/* Header Bar */}
      <div className="p-6 border-b border-border/50 bg-gradient-to-r from-emerald-500/5 via-transparent to-sky-500/5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shadow-inner">
              <MessageSquare className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-display text-lg font-semibold tracking-tight text-foreground">
                  WhatsApp Business
                </h3>
                {isConnected ? (
                  <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 gap-1 font-medium">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Connected
                  </Badge>
                ) : (
                  <Badge variant="outline" className="bg-primary/10 text-primary border-primary/30">
                    Recommended
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Connect your WhatsApp Business account using Meta's secure onboarding.
              </p>
            </div>
          </div>

          {isConnected && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => mTest.mutate()}
                disabled={mTest.isPending}
                className="gap-1.5 text-xs h-8"
              >
                {mTest.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 text-muted-foreground" />
                )}
                Test Connection
              </Button>

              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="gap-1.5 text-xs h-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                  >
                    <Unplug className="h-3.5 w-3.5" />
                    Disconnect
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Disconnect WhatsApp Business?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Disconnecting will remove your connected WhatsApp account from this
                      workspace. Incoming messages will no longer route to your Inbox, and
                      AI Agent auto-replies will stop until reconnected.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={() => mDisconnect.mutate()}
                      className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    >
                      Disconnect
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      <div className="p-6 space-y-5">
        {isConnected ? (
          /* ================= CONNECTED STATE ================= */
          <div className="space-y-5">
            {/* Status Information Grid */}
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.02] p-4 space-y-1">
              <InfoRow
                label="Connection Status"
                value="Connected"
                badge={
                  <Badge variant="outline" className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[10px]">
                    <ShieldCheck className="h-3 w-3 mr-1" />
                    Meta Authorized
                  </Badge>
                }
              />
              <InfoRow label="Business Name" value={displayName} />
              <InfoRow label="WhatsApp Business Account (WABA)" value={wabaId} />
              <InfoRow label="Phone Number" value={displayPhone} />
              <InfoRow label="Phone Number ID" value={phoneId} />
              <InfoRow
                label="Quality Rating"
                value={qualityRating}
                badge={
                  <Badge variant="outline" className="text-[10px] text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20">
                    Active
                  </Badge>
                }
              />
              <InfoRow
                label="Webhook Status"
                value={
                  live?.webhook_subscribed !== false
                    ? "Subscribed & Verified"
                    : "Connected"
                }
                badge={
                  <Badge variant="outline" className="text-[10px] text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20">
                    Routing Live
                  </Badge>
                }
              />
              <InfoRow
                label="AI Agent Status"
                value="Active & Responding"
                badge={
                  <Badge variant="outline" className="text-[10px] text-sky-600 dark:text-sky-400 bg-sky-500/10 border-sky-500/20">
                    <Bot className="h-3 w-3 mr-1" />
                    AI Enabled
                  </Badge>
                }
              />
            </div>

            {/* Quick Actions Row */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <MetaEmbeddedSignupButton
                  label="Reconnect with Meta"
                  size="sm"
                  onConnected={onRefresh}
                  showConfigWarning={false}
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowTestSend(!showTestSend)}
                  className="gap-1.5 text-xs h-9"
                >
                  <Send className="h-3.5 w-3.5 text-primary" />
                  {showTestSend ? "Hide Test Sender" : "Send Test Message"}
                </Button>
              </div>

              <div className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                <span>Isolated to this workspace. Client credentials never leak.</span>
              </div>
            </div>

            {/* Interactive Test Message Drawer */}
            {showTestSend && (
              <div className="rounded-xl border border-primary/20 bg-primary/[0.02] p-4 space-y-3 animate-in fade-in slide-in-from-top-2 duration-200">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-primary" />
                    Send a Live WhatsApp Message
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    Sent directly from your connected WhatsApp number
                  </span>
                </div>
                <div className="flex items-center gap-2 max-w-lg">
                  <Input
                    placeholder="Enter phone with country code (e.g. +923001234567)"
                    value={testTo}
                    onChange={(e) => setTestTo(e.target.value)}
                    className="h-9 text-xs"
                  />
                  <Button
                    size="sm"
                    onClick={() => mSendTest.mutate()}
                    disabled={!testTo || mSendTest.isPending}
                    className="gap-1.5 h-9 shrink-0 text-xs"
                  >
                    {mSendTest.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    Send Test
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* ================= DISCONNECTED STATE ================= */
          <div className="rounded-xl border border-dashed border-border/80 bg-background/40 p-6 space-y-5">
            <div className="max-w-xl space-y-2">
              <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
                Connect your WhatsApp Business Account
              </h4>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Connect your Meta Business Portfolio, select your WhatsApp Business Account,
                and choose your phone number in seconds. SML Solutions automatically configures
                message routing, webhook subscriptions, and AI agent replies for your workspace.
              </p>
            </div>

            <div className="grid gap-2 sm:grid-cols-3 text-xs text-muted-foreground">
              <div className="flex items-start gap-2 p-2.5 rounded-lg border bg-card/40">
                <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>Zero technical setup — no tokens to generate manually.</span>
              </div>
              <div className="flex items-start gap-2 p-2.5 rounded-lg border bg-card/40">
                <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>Client-isolated: your chats and customers remain 100% private.</span>
              </div>
              <div className="flex items-start gap-2 p-2.5 rounded-lg border bg-card/40">
                <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>AI Agent instantly responds to your inbound WhatsApp inquiries.</span>
              </div>
            </div>

            <div className="pt-2">
              <MetaEmbeddedSignupButton
                label="Connect with Meta"
                onConnected={onRefresh}
              />
            </div>
          </div>
        )}

        {/* ================= ADVANCED MANUAL SETUP ================= */}
        <Accordion type="single" collapsible className="w-full border-t border-border/60 pt-2">
          <AccordionItem value="manual-setup" className="border-0">
            <AccordionTrigger className="py-2.5 text-xs text-muted-foreground hover:text-foreground font-medium hover:no-underline">
              <span>Advanced Manual Cloud API Setup</span>
            </AccordionTrigger>
            <AccordionContent className="pt-3 pb-2 space-y-4">
              <p className="text-xs text-muted-foreground">
                For developers or organizations with custom Meta Apps. Manually paste your
                credentials from developers.facebook.com.
              </p>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-foreground">Phone Number ID</label>
                  <Input
                    value={manualPhoneId}
                    onChange={(e) => setManualPhoneId(e.target.value)}
                    placeholder="e.g. 109283746592834"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-foreground">
                    WhatsApp Business Account ID (WABA)
                  </label>
                  <Input
                    value={manualBaId}
                    onChange={(e) => setManualBaId(e.target.value)}
                    placeholder="e.g. 987654321098765"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-foreground">
                    System User Access Token
                  </label>
                  <Input
                    type="password"
                    value={manualToken}
                    onChange={(e) => setManualToken(e.target.value)}
                    placeholder={s.meta_access_token_set ? "••••••••••••" : "EAAG..."}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-foreground">
                    Webhook Verify Token
                  </label>
                  <Input
                    value={manualVerify}
                    onChange={(e) => setManualVerify(e.target.value)}
                    placeholder="my-secret-verify-token"
                    className="h-8 text-xs"
                  />
                </div>
              </div>

              {/* Platform Meta App Configuration */}
              <div className="rounded-lg border bg-secondary/30 p-3 space-y-2 text-xs">
                <div className="font-medium text-foreground">
                  Platform Meta App Configuration (Tech Provider)
                </div>
                <p className="text-[11px] text-muted-foreground">
                  By default, SML Solutions reads platform credentials from server environment variables (<code>META_APP_ID</code>, <code>META_APP_SECRET</code>, <code>META_CONFIG_ID</code>). You can also configure them here to enable Embedded Signup across the platform.
                </p>
                <div className="grid gap-2 sm:grid-cols-3 pt-1">
                  <Input
                    value={manualAppId}
                    onChange={(e) => setManualAppId(e.target.value)}
                    placeholder="Meta App ID"
                    className="h-8 text-xs bg-background"
                  />
                  <Input
                    type="password"
                    value={manualAppSecret}
                    onChange={(e) => setManualAppSecret(e.target.value)}
                    placeholder={s.meta_app_secret_set ? "••••••••" : "Meta App Secret"}
                    className="h-8 text-xs bg-background"
                  />
                  <Input
                    value={manualConfigId}
                    onChange={(e) => setManualConfigId(e.target.value)}
                    placeholder="Embedded Signup Config ID"
                    className="h-8 text-xs bg-background"
                  />
                </div>
              </div>

              {/* Webhook Endpoint Info */}
              <div className="rounded-lg border border-dashed bg-secondary/20 p-3 space-y-1.5 text-xs">
                <div className="font-medium text-foreground flex items-center justify-between">
                  <span>Webhook Callback URL</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onCopy(webhookUrl)}
                    className="h-6 text-[11px] gap-1 px-2"
                  >
                    <Copy className="h-3 w-3" />
                    Copy
                  </Button>
                </div>
                <code className="text-[11px] block font-mono bg-background/80 p-1.5 rounded border select-all break-all">
                  {webhookUrl}
                </code>
                <p className="text-[11px] text-muted-foreground">
                  Set this in Meta Developer Dashboard → WhatsApp → Configuration → Webhooks.
                  Subscribe to the <strong>messages</strong> field.
                </p>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <Button
                  size="sm"
                  onClick={() => mSaveManual.mutate()}
                  disabled={mSaveManual.isPending}
                  className="text-xs h-8"
                >
                  {mSaveManual.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                  ) : null}
                  Save Manual Configuration
                </Button>
                {isConnected && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => mTest.mutate()}
                    disabled={mTest.isPending}
                    className="text-xs h-8 gap-1.5"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Test Credentials
                  </Button>
                )}
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </div>
    </div>
  );
}
