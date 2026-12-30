import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { getBusinessProfile, saveBusinessProfile } from "@/lib/business.functions";
import { BILLING_FIELDS, LEAD_FORMS, LEAD_FORM_KEY, sellerKey } from "@/lib/client-details";
import { FieldInput, selectClass } from "@/components/client-details-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Building2, Save, Sparkles } from "lucide-react";
import { toast } from "sonner";

const opts = queryOptions({ queryKey: ["business-profile"], queryFn: () => getBusinessProfile() });

export const Route = createFileRoute("/_authenticated/business")({
  head: () => ({ meta: [{ title: "Business Profile — SML Solutions" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(opts),
  component: BusinessPage,
});

const TONES = ["friendly", "professional", "casual", "playful", "formal", "empathetic"];
const SALES_STYLES = ["consultative", "soft-sell", "direct", "educational", "high-energy"];
const RESPONSE_STYLES = ["concise", "detailed", "bullet-points", "conversational"];

type Form = Record<string, any>;

const EMPTY: Form = {
  business_name: "",
  industry: "",
  tagline: "",
  description: "",
  services: "",
  pricing: "",
  faqs: "",
  working_hours: "",
  timezone: "",
  support_email: "",
  phone: "",
  website: "",
  social_links: { instagram: "", facebook: "", linkedin: "", twitter: "" },
  ai_tone: "friendly",
  ai_language: "English",
  ai_greeting: "",
  ai_sales_style: "consultative",
  ai_response_style: "concise",
  ai_forbidden_topics: "",
  ai_extra_instructions: "",
  notification_prefs: {
    email_new_lead: true,
    email_hot_lead: true,
    email_appointment: true,
    email_escalation: true,
    inapp_all: true,
  },
};

function BusinessPage() {
  const { data } = useSuspenseQuery(opts);
  const qc = useQueryClient();
  const save = useServerFn(saveBusinessProfile);
  const [f, setF] = useState<Form>(EMPTY);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data.profile) {
      const social = (data.profile as any).social_links || {};
      setF({
        ...EMPTY,
        ...(data.profile as any),
        social_links: { ...EMPTY.social_links, ...social },
      });
    }
  }, [data.profile]);

  const set = (k: string, v: any) => setF((p) => ({ ...p, [k]: v }));
  const setSocial = (k: string, v: string) =>
    setF((p) => ({ ...p, social_links: { ...p.social_links, [k]: v } }));

  const onSave = async () => {
    setSaving(true);
    try {
      const payload = { ...f };
      // strip nulls
      Object.keys(payload).forEach((k) => {
        if (payload[k] === null) payload[k] = "";
      });
      await save({ data: payload });
      toast.success("Business profile saved — Agent will use it on next reply");
      qc.invalidateQueries({ queryKey: ["business-profile"] });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto h-full max-w-4xl space-y-8 overflow-y-auto overscroll-contain p-6 pb-24">
      <header className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs uppercase text-muted-foreground">
            <Building2 className="h-3.5 w-3.5" /> Business
          </div>
          <h1 className="font-display text-2xl font-semibold">Business Profile & Agent Personality</h1>
          <p className="text-sm text-muted-foreground">
            The agent uses this information when it replies on WhatsApp.
          </p>
        </div>
        <Button onClick={onSave} disabled={saving}>
          <Save className="mr-2 h-4 w-4" /> {saving ? "Saving…" : "Save"}
        </Button>
      </header>

      <Section title="Business Identity">
        <Field label="Business name">
          <Input
            value={f.business_name ?? ""}
            onChange={(e) => set("business_name", e.target.value)}
            placeholder="Acme Inc."
          />
        </Field>
        <Field label="Industry">
          <Input
            value={f.industry ?? ""}
            onChange={(e) => set("industry", e.target.value)}
            placeholder="SaaS, real estate, clinic…"
          />
        </Field>
        <Field label="Tagline" full>
          <Input
            value={f.tagline ?? ""}
            onChange={(e) => set("tagline", e.target.value)}
            placeholder="One-liner about what you do"
          />
        </Field>
        <Field label="Description" full>
          <Textarea
            rows={3}
            value={f.description ?? ""}
            onChange={(e) => set("description", e.target.value)}
            placeholder="Who you are, who you serve"
          />
        </Field>
      </Section>

      <Section title="Tax and invoice details">
        {BILLING_FIELDS.map((b) => (
          <FieldInput key={b.key} idPrefix="seller" field={b} value={f.social_links?.[sellerKey(b.key)] ?? ""} onChange={(v) => setSocial(sellerKey(b.key), v)} />
        ))}
        <Field label="Lead type used for new leads">
          <select aria-label="Lead type" className={selectClass} value={f.social_links?.[LEAD_FORM_KEY] ?? "general"} onChange={(e) => setSocial(LEAD_FORM_KEY, e.target.value)}>
            {Object.entries(LEAD_FORMS).map(([k, l]) => <option key={k} value={k}>{l.label}</option>)}
          </select>
        </Field>
        <Field label="Default currency">
          <Input value={f.default_currency ?? ""} maxLength={3} placeholder="AED" onChange={(e) => set("default_currency", e.target.value.toUpperCase())} />
        </Field>
        <Field label="Default VAT %">
          <Input type="number" min={0} max={100} step="0.1" value={f.default_tax_rate ?? 0} onChange={(e) => set("default_tax_rate", Number(e.target.value))} />
        </Field>
      </Section>

      <Section title="Offerings">
        <Field label="Services / Products" full>
          <Textarea
            rows={4}
            value={f.services ?? ""}
            onChange={(e) => set("services", e.target.value)}
            placeholder="• Service A — what it does\n• Service B …"
          />
        </Field>
        <Field label="Pricing" full>
          <Textarea
            rows={3}
            value={f.pricing ?? ""}
            onChange={(e) => set("pricing", e.target.value)}
            placeholder="Starter $X/mo, Pro $Y/mo …"
          />
        </Field>
        <Field label="FAQs" full>
          <Textarea
            rows={5}
            value={f.faqs ?? ""}
            onChange={(e) => set("faqs", e.target.value)}
            placeholder="Q: Do you ship internationally?\nA: Yes, …"
          />
        </Field>
      </Section>

      <Section title="Contact & Availability">
        <Field label="Working hours">
          <Input
            value={f.working_hours ?? ""}
            onChange={(e) => set("working_hours", e.target.value)}
            placeholder="Mon–Fri 9am–6pm"
          />
        </Field>
        <Field label="Timezone">
          <Input
            value={f.timezone ?? ""}
            onChange={(e) => set("timezone", e.target.value)}
            placeholder="Asia/Karachi"
          />
        </Field>
        <Field label="Support email">
          <Input
            type="email"
            value={f.support_email ?? ""}
            onChange={(e) => set("support_email", e.target.value)}
            placeholder="hello@acme.com"
          />
        </Field>
        <Field label="Phone">
          <Input
            value={f.phone ?? ""}
            onChange={(e) => set("phone", e.target.value)}
            placeholder="+92…"
          />
        </Field>
        <Field label="Website" full>
          <Input
            value={f.website ?? ""}
            onChange={(e) => set("website", e.target.value)}
            placeholder="https://acme.com"
          />
        </Field>
      </Section>

      <Section title="Social links">
        <Field label="Instagram">
          <Input
            value={f.social_links?.instagram ?? ""}
            onChange={(e) => setSocial("instagram", e.target.value)}
          />
        </Field>
        <Field label="Facebook">
          <Input
            value={f.social_links?.facebook ?? ""}
            onChange={(e) => setSocial("facebook", e.target.value)}
          />
        </Field>
        <Field label="LinkedIn">
          <Input
            value={f.social_links?.linkedin ?? ""}
            onChange={(e) => setSocial("linkedin", e.target.value)}
          />
        </Field>
        <Field label="Twitter / X">
          <Input
            value={f.social_links?.twitter ?? ""}
            onChange={(e) => setSocial("twitter", e.target.value)}
          />
        </Field>
      </Section>

      <Section title="Agent Personality" icon={<Sparkles className="h-3.5 w-3.5" />}>
        <Field label="Tone">
          <Select value={f.ai_tone} onValueChange={(v) => set("ai_tone", v)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TONES.map((t) => (
                <SelectItem key={t} value={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Language">
          <Input
            value={f.ai_language ?? ""}
            onChange={(e) => set("ai_language", e.target.value)}
            placeholder="English, Urdu, Hinglish…"
          />
        </Field>
        <Field label="Sales style">
          <Select value={f.ai_sales_style} onValueChange={(v) => set("ai_sales_style", v)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SALES_STYLES.map((t) => (
                <SelectItem key={t} value={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Response style">
          <Select value={f.ai_response_style} onValueChange={(v) => set("ai_response_style", v)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RESPONSE_STYLES.map((t) => (
                <SelectItem key={t} value={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Greeting" full>
          <Textarea
            rows={2}
            value={f.ai_greeting ?? ""}
            onChange={(e) => set("ai_greeting", e.target.value)}
            placeholder="Hey there 👋 — welcome to Acme!"
          />
        </Field>
        <Field label="Forbidden topics" full>
          <Textarea
            rows={2}
            value={f.ai_forbidden_topics ?? ""}
            onChange={(e) => set("ai_forbidden_topics", e.target.value)}
            placeholder="Politics, competitor names…"
          />
        </Field>
        <Field label="Extra instructions" full>
          <Textarea
            rows={4}
            value={f.ai_extra_instructions ?? ""}
            onChange={(e) => set("ai_extra_instructions", e.target.value)}
            placeholder="Always ask for budget before quoting…"
          />
        </Field>
      </Section>

      <Section title="Notifications">
        {[
          ["email_new_lead", "Email me on new lead"],
          ["email_hot_lead", "Email me when a lead turns Hot"],
          ["email_appointment", "Email me on appointment booked / completed"],
          ["email_escalation", "Email me on escalations"],
          ["inapp_all", "Show in-app toasts for all of the above"],
        ].map(([k, label]) => (
          <label key={k} className="flex cursor-pointer items-center justify-between rounded-md border border-border bg-background px-3 py-2 sm:col-span-2">
            <span className="text-sm">{label}</span>
            <input
              type="checkbox"
              checked={!!f.notification_prefs?.[k]}
              onChange={(e) => set("notification_prefs", { ...(f.notification_prefs ?? {}), [k]: e.target.checked })}
              className="h-4 w-4 accent-primary"
            />
          </label>
        ))}
      </Section>

      <div className="flex justify-end">
        <Button onClick={onSave} disabled={saving} size="lg">
          <Save className="mr-2 h-4 w-4" /> {saving ? "Saving…" : "Save business profile"}
        </Button>
      </div>
    </div>
  );
}

function Section({
  title,
  icon,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-border bg-card p-5">
      <h2 className="mb-4 flex items-center gap-2 font-display text-sm font-semibold uppercase text-muted-foreground">
        {icon} {title}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function Field({
  label,
  full,
  children,
}: {
  label: string;
  full?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={full ? "sm:col-span-2 space-y-1.5" : "space-y-1.5"}>
      <Label className="text-xs">{label}</Label>
      {children}
    </div>
  );
}
