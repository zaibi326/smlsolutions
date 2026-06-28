import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  CheckCircle2, AlertCircle, Loader2, Mail, MessageSquare, Building2, Calendar as CalIcon, ArrowRight, ArrowLeft,
} from "lucide-react";
import {
  listIntegrations, saveIntegration, testIntegration,
} from "@/lib/integrations.functions";
import { getSettings, saveSettings, testTwilio } from "@/lib/settings.functions";
import { getBusinessProfile, saveBusinessProfile } from "@/lib/business.functions";
import { startOAuth } from "@/lib/integrations-oauth.functions";

export const Route = createFileRoute("/_authenticated/setup-wizard")({
  component: SetupWizard,
  errorComponent: ({ error }) => <div className="p-6 text-sm text-destructive">{error.message}</div>,
  notFoundComponent: () => <div className="p-6">Not found</div>,
});

type StepKey = "smtp" | "twilio" | "business" | "calendar";

const STEPS: { key: StepKey; title: string; icon: any; desc: string }[] = [
  { key: "smtp", title: "Email (SMTP)", icon: Mail, desc: "Send confirmation emails & ICS invites." },
  { key: "twilio", title: "Twilio SMS", icon: MessageSquare, desc: "Send SMS reminders to customers." },
  { key: "business", title: "Business Profile", icon: Building2, desc: "Owner email & phone for booking alerts." },
  { key: "calendar", title: "Calendar", icon: CalIcon, desc: "Push appointments to Google or Outlook." },
];

function StatusBadge({ ok, error }: { ok?: boolean; error?: string | null }) {
  if (ok) return <Badge className="bg-emerald-600 hover:bg-emerald-600 gap-1"><CheckCircle2 className="h-3 w-3" /> Connected</Badge>;
  if (error) return <Badge variant="destructive" className="gap-1 max-w-[260px] truncate"><AlertCircle className="h-3 w-3 shrink-0" /> {error}</Badge>;
  return <Badge variant="secondary">Not configured</Badge>;
}

function SetupWizard() {
  const [step, setStep] = useState(0);
  const qc = useQueryClient();
  const fetchInteg = useServerFn(listIntegrations);
  const fetchSettings = useServerFn(getSettings);
  const fetchBiz = useServerFn(getBusinessProfile);

  const integQ = useQuery({ queryKey: ["wizard-integrations"], queryFn: () => fetchInteg() });
  const setQ = useQuery({ queryKey: ["wizard-settings"], queryFn: () => fetchSettings() });
  const bizQ = useQuery({ queryKey: ["wizard-biz"], queryFn: () => fetchBiz() });

  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: ["wizard-integrations"] });
    qc.invalidateQueries({ queryKey: ["wizard-settings"] });
    qc.invalidateQueries({ queryKey: ["wizard-biz"] });
  };

  const smtp = integQ.data?.integrations?.find((i: any) => i.provider === "email_smtp");
  const gcal = integQ.data?.integrations?.find((i: any) => i.provider === "google_calendar");
  const ocal = integQ.data?.integrations?.find((i: any) => i.provider === "outlook_calendar");
  const ws = setQ.data?.settings;
  const biz = bizQ.data?.profile;

  const status = useMemo(() => ({
    smtp: { ok: !!smtp?.is_connected, error: smtp?.last_error },
    twilio: { ok: ws?.twilio_status === "connected", error: ws?.twilio_last_error },
    business: { ok: !!(biz?.support_email && biz?.phone), error: null as string | null },
    calendar: {
      ok: !!(gcal?.is_connected || ocal?.is_connected),
      error: gcal?.last_error || ocal?.last_error || null,
    },
  }), [smtp, ws, biz, gcal, ocal]);

  const allDone = status.smtp.ok && status.twilio.ok && status.business.ok && status.calendar.ok;

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 md:p-8">
      <header>
        <h1 className="text-2xl font-semibold">Integrations Setup Wizard</h1>
        <p className="text-sm text-muted-foreground">Connect the 4 channels needed for end-to-end booking confirmations.</p>
      </header>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {STEPS.map((s, i) => {
          const st = status[s.key];
          const active = i === step;
          const Icon = s.icon;
          return (
            <button
              key={s.key}
              onClick={() => setStep(i)}
              className={`rounded-lg border p-3 text-left transition ${active ? "border-primary bg-accent" : "hover:bg-accent/50"}`}
            >
              <div className="mb-2 flex items-center justify-between">
                <Icon className="h-4 w-4" />
                {st.ok ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <span className="text-xs text-muted-foreground">{i + 1}/4</span>}
              </div>
              <div className="text-sm font-medium leading-tight">{s.title}</div>
            </button>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                {(() => { const I = STEPS[step].icon; return <I className="h-5 w-5" />; })()}
                {STEPS[step].title}
              </CardTitle>
              <CardDescription>{STEPS[step].desc}</CardDescription>
            </div>
            <StatusBadge ok={status[STEPS[step].key].ok} error={status[STEPS[step].key].error} />
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {STEPS[step].key === "smtp" && <SmtpStep current={smtp} onChanged={refreshAll} />}
          {STEPS[step].key === "twilio" && <TwilioStep current={ws} onChanged={refreshAll} />}
          {STEPS[step].key === "business" && <BusinessStep current={biz} onChanged={refreshAll} />}
          {STEPS[step].key === "calendar" && <CalendarStep gcal={gcal} ocal={ocal} onChanged={refreshAll} />}
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
        <Button variant="outline" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>
          <ArrowLeft className="mr-2 h-4 w-4" /> Back
        </Button>
        {step < STEPS.length - 1 ? (
          <Button onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}>
            Next <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        ) : (
          <Badge variant={allDone ? "default" : "secondary"} className={allDone ? "bg-emerald-600 hover:bg-emerald-600" : ""}>
            {allDone ? "All 4 channels connected ✓" : "Some channels still pending"}
          </Badge>
        )}
      </div>
    </div>
  );
}

/* ---------- Step 1: SMTP ---------- */
function SmtpStep({ current, onChanged }: { current: any; onChanged: () => void }) {
  const cfg = current?.config ?? {};
  const [host, setHost] = useState(cfg.smtp_host ?? "");
  const [port, setPort] = useState(String(cfg.smtp_port ?? "587"));
  const [user, setUser] = useState(cfg.smtp_username ?? "");
  const [pass, setPass] = useState("");
  const [enc, setEnc] = useState(cfg.encryption ?? "tls");
  const [from, setFrom] = useState(cfg.sender_email ?? "");
  const [name, setName] = useState(cfg.sender_name ?? "SML Solutions");
  const [testTo, setTestTo] = useState(cfg.test_email ?? "");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const c = current?.config ?? {};
    setHost(c.smtp_host ?? ""); setPort(String(c.smtp_port ?? "587"));
    setUser(c.smtp_username ?? ""); setEnc(c.encryption ?? "tls");
    setFrom(c.sender_email ?? ""); setName(c.sender_name ?? "SML Solutions");
    setTestTo(c.test_email ?? "");
  }, [current?.config]);

  const save = useServerFn(saveIntegration);
  const test = useServerFn(testIntegration);

  const validate = () => {
    if (!host) return "SMTP host required";
    const p = Number(port); if (!p || p < 1 || p > 65535) return "Port must be 1-65535";
    if (!user) return "Username required";
    if (!cfg.smtp_password_set && !pass) return "Password required";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from)) return "Sender email invalid";
    return null;
  };

  const handleSaveTest = async () => {
    const err = validate(); if (err) { toast.error(err); return; }
    setBusy(true);
    try {
      await save({ data: { provider: "email_smtp", config: {
        smtp_host: host, smtp_port: Number(port), smtp_username: user,
        smtp_password: pass, encryption: enc, sender_email: from, sender_name: name, test_email: testTo || from,
      }}});
      const r = await test({ data: { provider: "email_smtp" } });
      if (r.ok) toast.success("SMTP connected — test email sent");
      else toast.error(r.error || "Test failed");
      onChanged();
    } catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };

  return (
    <>
      <Row><Field label="SMTP Host *"><Input value={host} onChange={(e) => setHost(e.target.value)} placeholder="smtp.gmail.com" /></Field>
        <Field label="Port *"><Input value={port} onChange={(e) => setPort(e.target.value)} placeholder="587" /></Field></Row>
      <Row><Field label="Username *"><Input value={user} onChange={(e) => setUser(e.target.value)} placeholder="you@domain.com" /></Field>
        <Field label={cfg.smtp_password_set ? "Password (leave blank to keep)" : "Password *"}><Input type="password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder={cfg.smtp_password_set ? "••••••••" : "App password"} /></Field></Row>
      <Row><Field label="Encryption">
          <select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={enc} onChange={(e) => setEnc(e.target.value)}>
            <option value="tls">TLS (STARTTLS)</option><option value="ssl">SSL</option><option value="none">None</option>
          </select></Field>
        <Field label="Sender Name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field></Row>
      <Row><Field label="Sender Email *"><Input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="no-reply@yourdomain.com" /></Field>
        <Field label="Test Recipient"><Input value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="defaults to sender email" /></Field></Row>
      <Button onClick={handleSaveTest} disabled={busy}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Save & Send Test Email</Button>
    </>
  );
}

/* ---------- Step 2: Twilio SMS ---------- */
function TwilioStep({ current, onChanged }: { current: any; onChanged: () => void }) {
  const [sid, setSid] = useState(current?.twilio_account_sid ?? "");
  const [token, setToken] = useState("");
  const [phone, setPhone] = useState(current?.twilio_phone_number ?? "");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSid(current?.twilio_account_sid ?? "");
    setPhone(current?.twilio_phone_number ?? "");
  }, [current?.twilio_account_sid, current?.twilio_phone_number]);

  const save = useServerFn(saveSettings);
  const test = useServerFn(testTwilio);

  const validate = () => {
    if (!sid || !sid.startsWith("AC")) return "Account SID must start with AC";
    if (!current?.twilio_auth_token_set && !token) return "Auth Token required";
    if (!phone || !phone.startsWith("+")) return "Phone must be E.164 (+15551234567)";
    return null;
  };

  const handle = async () => {
    const err = validate(); if (err) { toast.error(err); return; }
    setBusy(true);
    try {
      await save({ data: {
        twilio_account_sid: sid,
        twilio_auth_token: token || undefined,
        twilio_phone_number: phone,
        sms_enabled: true,
      }});
      const r = await test({});
      if (r.ok) toast.success("Twilio connected"); else toast.error(r.error || "Test failed");
      onChanged();
    } catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };

  return (
    <>
      <Field label="Account SID *"><Input value={sid} onChange={(e) => setSid(e.target.value)} placeholder="ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" /></Field>
      <Field label={current?.twilio_auth_token_set ? "Auth Token (leave blank to keep)" : "Auth Token *"}>
        <Input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={current?.twilio_auth_token_set ? "••••••••" : "Auth token"} /></Field>
      <Field label="From Phone Number * (E.164)"><Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+15551234567" /></Field>
      <Button onClick={handle} disabled={busy}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Save & Test Twilio</Button>
    </>
  );
}

/* ---------- Step 3: Business Profile ---------- */
function BusinessStep({ current, onChanged }: { current: any; onChanged: () => void }) {
  const [email, setEmail] = useState(current?.support_email ?? "");
  const [phone, setPhone] = useState(current?.phone ?? "");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setEmail(current?.support_email ?? ""); setPhone(current?.phone ?? ""); }, [current?.support_email, current?.phone]);

  const save = useServerFn(saveBusinessProfile);

  const handle = async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast.error("Owner email invalid"); return; }
    if (!phone || phone.length < 8) { toast.error("Owner phone required"); return; }
    setBusy(true);
    try {
      await save({ data: { ...current, support_email: email, phone,
        ai_tone: current?.ai_tone || "professional",
        ai_language: current?.ai_language || "en",
        ai_sales_style: current?.ai_sales_style || "consultative",
        ai_response_style: current?.ai_response_style || "concise",
      } as any });
      toast.success("Business profile saved");
      onChanged();
    } catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };

  return (
    <>
      <p className="text-xs text-muted-foreground">These are used to notify YOU (the salesperson) when a new booking comes in.</p>
      <Field label="Owner Email *"><Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@business.com" /></Field>
      <Field label="Owner Phone * (E.164)"><Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+15551234567" /></Field>
      <Button onClick={handle} disabled={busy}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Save</Button>
    </>
  );
}

/* ---------- Step 4: Calendar (Google or Outlook) ---------- */
function CalendarStep({ gcal, ocal, onChanged }: { gcal: any; ocal: any; onChanged: () => void }) {
  const [provider, setProvider] = useState<"google_calendar" | "outlook_calendar">(ocal?.is_connected ? "outlook_calendar" : "google_calendar");
  const current = provider === "google_calendar" ? gcal : ocal;
  const cfg = current?.config ?? {};
  const [cid, setCid] = useState(cfg.client_id ?? "");
  const [cs, setCs] = useState("");
  const [tenant, setTenant] = useState(cfg.tenant_id ?? "common");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const c = (provider === "google_calendar" ? gcal : ocal)?.config ?? {};
    setCid(c.client_id ?? ""); setTenant(c.tenant_id ?? "common"); setCs("");
  }, [provider, gcal, ocal]);

  const save = useServerFn(saveIntegration);
  const test = useServerFn(testIntegration);
  const start = useServerFn(startOAuth);

  const redirectUri = typeof window !== "undefined"
    ? `${window.location.origin}/api/public/integrations/${provider === "google_calendar" ? "google" : "outlook"}/callback`
    : "";

  const handleSaveCreds = async () => {
    if (!cid) { toast.error("Client ID required"); return; }
    if (!cfg.client_secret_set && !cs) { toast.error("Client Secret required"); return; }
    setBusy(true);
    try {
      await save({ data: { provider, config: {
        client_id: cid, client_secret: cs, ...(provider === "outlook_calendar" ? { tenant_id: tenant } : {}),
      }}});
      toast.success("Credentials saved");
      onChanged();
    } catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };

  const handleConnect = async () => {
    setBusy(true);
    try {
      const r = await start({ data: { provider, redirect_uri: redirectUri } });
      window.location.href = r.authUrl;
    } catch (e: any) { toast.error(e.message); setBusy(false); }
  };

  const handleTest = async () => {
    setBusy(true);
    try {
      const r = await test({ data: { provider } });
      if (r.ok) toast.success("Calendar connected"); else toast.error(r.error || "Test failed");
      onChanged();
    } catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };

  return (
    <>
      <Field label="Provider">
        <select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={provider} onChange={(e) => setProvider(e.target.value as any)}>
          <option value="google_calendar">Google Calendar</option>
          <option value="outlook_calendar">Outlook Calendar</option>
        </select>
      </Field>
      <Field label="Client ID *"><Input value={cid} onChange={(e) => setCid(e.target.value)} /></Field>
      <Field label={cfg.client_secret_set ? "Client Secret (leave blank to keep)" : "Client Secret *"}>
        <Input type="password" value={cs} onChange={(e) => setCs(e.target.value)} placeholder={cfg.client_secret_set ? "••••••••" : "Secret"} /></Field>
      {provider === "outlook_calendar" && (
        <Field label="Tenant ID"><Input value={tenant} onChange={(e) => setTenant(e.target.value)} placeholder="common" /></Field>
      )}
      <div className="rounded-md border bg-muted/40 p-3 text-xs">
        <div className="font-medium">Redirect URI (add this in your OAuth app):</div>
        <code className="break-all text-[11px]">{redirectUri}</code>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={handleSaveCreds} disabled={busy}>Save Credentials</Button>
        <Button onClick={handleConnect} disabled={busy || !cfg.client_id}>
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Connect via OAuth
        </Button>
        <Button variant="secondary" onClick={handleTest} disabled={busy || !current}>Test Connection</Button>
      </div>
      {!cfg.client_id && <p className="text-xs text-muted-foreground">Save credentials first, then click Connect.</p>}
    </>
  );
}

/* ---------- Small layout helpers ---------- */
function Row({ children }: { children: React.ReactNode }) { return <div className="grid gap-3 md:grid-cols-2">{children}</div>; }
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="space-y-1.5"><Label className="text-xs">{label}</Label>{children}</div>;
}
