import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { getBusinessProfile } from "@/lib/business.functions";
import { updateContactDetails } from "@/lib/contacts.functions";
import { BILLING_FIELDS, LEAD_FORMS, billingOf, leadFormOf, type FieldDef } from "@/lib/client-details";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const selectClass = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";

export function FieldInput({ field, value, onChange, idPrefix }: { field: FieldDef; value: string; onChange: (v: string) => void; idPrefix: string }) {
  const id = `${idPrefix}-${field.key}`;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs">{field.label}</Label>
      {field.options ? (
        <select id={id} className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Not set</option>
          {field.options.map((o) => <option key={o}>{o}</option>)}
        </select>
      ) : (
        <Input id={id} type={field.type ?? "text"} maxLength={255} placeholder={field.placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  );
}

/** Company, tax and business-specific details of one lead. */
export function ClientDetailsForm({ contact }: { contact: any }) {
  const profile = useQuery({ queryKey: ["business-profile"], queryFn: () => getBusinessProfile() });
  if (profile.isLoading) return <div className="p-6 text-center text-sm text-muted-foreground">Loading…</div>;
  return <DetailsEditor key={contact.id} contact={contact} defaultForm={leadFormOf(profile.data?.profile)} />;
}

function DetailsEditor({ contact, defaultForm }: { contact: any; defaultForm: string }) {
  const saved = contact.lead_data ?? {};
  const [company, setCompany] = useState<string>(contact.company_name ?? "");
  const [billing, setBilling] = useState<Record<string, string>>(billingOf(contact));
  const [form, setForm] = useState<string>(LEAD_FORMS[saved.form] ? saved.form : defaultForm);
  const [details, setDetails] = useState<Record<string, string>>(saved.details ?? {});
  const [custom, setCustom] = useState<{ label: string; value: string }[]>(saved.custom ?? []);
  const [saving, setSaving] = useState(false);
  const saveFn = useServerFn(updateContactDetails);
  const qc = useQueryClient();

  const save = async () => {
    const filled = custom.filter((c) => c.label.trim() || c.value.trim());
    if (filled.some((c) => !c.label.trim())) return toast.error("Give every extra field a name");
    setSaving(true);
    try {
      await saveFn({ data: { id: contact.id, company_name: company, billing, form, details, custom: filled } });
      qc.invalidateQueries({ queryKey: ["contacts"] });
      qc.invalidateQueries({ queryKey: ["contact-detail", contact.id] });
      toast.success("Details saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const setLine = (i: number, patch: Partial<{ label: string; value: string }>) =>
    setCustom(custom.map((c, n) => (n === i ? { ...c, ...patch } : c)));

  return (
    <div className="mt-4 space-y-6">
      <section className="space-y-3">
        <h3 className="text-sm font-medium">Company and tax</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <FieldInput idPrefix="company" field={{ key: "name", label: "Company name" }} value={company} onChange={setCompany} />
          {BILLING_FIELDS.map((f) => (
            <FieldInput key={f.key} idPrefix="billing" field={f} value={billing[f.key] ?? ""} onChange={(v) => setBilling({ ...billing, [f.key]: v })} />
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="lead-form" className="text-xs">Lead type</Label>
          <select id="lead-form" className={selectClass} value={form} onChange={(e) => setForm(e.target.value)}>
            {Object.entries(LEAD_FORMS).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}
          </select>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {LEAD_FORMS[form].fields.map((f) => (
            <FieldInput key={f.key} idPrefix="detail" field={f} value={details[f.key] ?? ""} onChange={(v) => setDetails({ ...details, [f.key]: v })} />
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-medium">Extra fields</h3>
        {custom.map((c, i) => (
          <div key={i} className="flex gap-2">
            <Input aria-label="Field name" placeholder="Name" maxLength={60} value={c.label} onChange={(e) => setLine(i, { label: e.target.value })} />
            <Input aria-label="Field value" placeholder="Value" maxLength={255} value={c.value} onChange={(e) => setLine(i, { value: e.target.value })} />
            <Button size="icon" variant="ghost" aria-label="Remove field" onClick={() => setCustom(custom.filter((_, n) => n !== i))}><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
        {custom.length < 20 && (
          <Button size="sm" variant="outline" onClick={() => setCustom([...custom, { label: "", value: "" }])}><Plus className="mr-1 h-3.5 w-3.5" />Add field</Button>
        )}
      </section>

      <Button onClick={save} disabled={saving} className="w-full">{saving ? "Saving…" : "Save details"}</Button>
    </div>
  );
}
