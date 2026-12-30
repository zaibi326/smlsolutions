// Company, tax and business-specific details for leads and for the workspace.
// Leads keep them in contacts.lead_data; the workspace keeps its own in
// business_profiles.social_links under "tax_" keys. Both columns are already
// JSON, so nothing here needs a database migration.
import { z } from "zod";

export type FieldDef = { key: string; label: string; placeholder?: string; options?: string[]; type?: "date" };

export const BILLING_FIELDS: FieldDef[] = [
  { key: "legal_name", label: "Legal name", placeholder: "As on the trade licence" },
  { key: "trn", label: "TRN (VAT number)", placeholder: "15 digits" },
  { key: "trade_licence", label: "Trade licence no." },
  { key: "peppol_id", label: "Peppol ID", placeholder: "0235:1234567890" },
  { key: "address", label: "Address" },
  { key: "city", label: "City / Emirate" },
  { key: "country", label: "Country", placeholder: "AE, PK…" },
];

export const LEAD_FORMS: Record<string, { label: string; fields: FieldDef[] }> = {
  general: { label: "General", fields: [] },
  accounting: {
    label: "Accounting & tax",
    fields: [
      { key: "service", label: "Service needed", options: ["Bookkeeping", "VAT return", "Corporate tax", "E-invoicing setup", "Audit", "Company setup", "Other"] },
      { key: "vat_registered", label: "VAT registered?", options: ["Yes", "No", "Not sure"] },
      { key: "revenue_band", label: "Yearly revenue", options: ["Below AED 50 million", "AED 50 million or more", "Not sure"] },
      { key: "accounting_software", label: "Accounting software", placeholder: "Tally, Zoho, QuickBooks, Excel…" },
      { key: "asp", label: "E-invoice provider (ASP)", placeholder: "Name, or not chosen yet" },
      { key: "vat_due", label: "Next VAT return due", type: "date" },
    ],
  },
  clinic: {
    label: "Clinic (booking only)",
    fields: [
      { key: "branch", label: "Branch" },
      { key: "visit_kind", label: "Visit", options: ["First visit", "Returning"] },
      { key: "preferred_day", label: "Preferred day", type: "date" },
      { key: "preferred_time", label: "Preferred time", options: ["Morning", "Afternoon", "Evening"] },
    ],
  },
  visa_travel: {
    label: "Visa & travel",
    fields: [
      { key: "destination", label: "Destination" },
      { key: "visa_kind", label: "Service", options: ["Visit visa", "Study visa", "Work visa", "Umrah", "Hajj", "Ticket", "Tour package", "Other"] },
      { key: "travel_date", label: "Travel date", type: "date" },
      { key: "travellers", label: "Travellers" },
      { key: "documents", label: "Documents", options: ["Not received", "Partly received", "Complete"] },
    ],
  },
  real_estate: {
    label: "Real estate",
    fields: [
      { key: "purpose", label: "Purpose", options: ["Buy", "Sell", "Rent", "Rent out"] },
      { key: "property_kind", label: "Property", options: ["House", "Flat", "Plot", "Shop", "Office", "Farm land"] },
      { key: "area", label: "Area / scheme" },
      { key: "size", label: "Size", placeholder: "5 marla, 1,200 sq ft…" },
      { key: "budget", label: "Budget" },
    ],
  },
  short_stay: {
    label: "Short-term rental",
    fields: [
      { key: "property", label: "Property" },
      { key: "check_in", label: "Check-in", type: "date" },
      { key: "check_out", label: "Check-out", type: "date" },
      { key: "guests", label: "Guests" },
      { key: "booked_via", label: "Booked via", options: ["Direct", "Airbnb", "Booking.com", "Vrbo", "Other"] },
    ],
  },
};

const text = z.string().trim().max(255);
export const detailsSchema = z.object({
  company_name: z.string().trim().max(200).optional(),
  billing: z.record(z.string().max(40), text).optional(),
  form: z.string().max(40).optional(),
  details: z.record(z.string().max(40), text).optional(),
  custom: z.array(z.object({ label: z.string().trim().min(1).max(60), value: text })).max(20).optional(),
});
export type ClientDetails = z.infer<typeof detailsSchema>;

/** Drops empty values and keys that are not in the list. */
export function pickFields(fields: FieldDef[], values: Record<string, string> | undefined) {
  const out: Record<string, string> = {};
  for (const f of fields) {
    const v = values?.[f.key]?.trim();
    if (v) out[f.key] = v;
  }
  return out;
}

export function billingOf(contact: any): Record<string, string> {
  const b = contact?.lead_data?.billing;
  return b && typeof b === "object" ? b : {};
}

const TAX = "tax_";
export function sellerOf(profile: any): Record<string, string> {
  const links = (profile?.social_links ?? {}) as Record<string, string>;
  const out: Record<string, string> = {};
  for (const f of BILLING_FIELDS) if (links[TAX + f.key]) out[f.key] = links[TAX + f.key];
  if (!out.legal_name && profile?.business_name) out.legal_name = profile.business_name;
  return out;
}
export const sellerKey = (key: string) => TAX + key;
export const LEAD_FORM_KEY = "lead_form";
export const leadFormOf = (profile: any): string => {
  const f = profile?.social_links?.[LEAD_FORM_KEY];
  return f && LEAD_FORMS[f] ? f : "general";
};
/** Only the public links, so tax details never reach the chat agent. */
export function publicLinks(links: any): [string, string][] {
  return Object.entries((links ?? {}) as Record<string, string>)
    .filter(([k, v]) => v && !k.startsWith(TAX) && k !== LEAD_FORM_KEY);
}

export type InvoiceLine = { description: string; qty: number; unit_price_cents: number; tax_rate: number };

/** Reads a stored line in either shape: the invoice form's, or older automatic deposits. */
export function readLine(raw: any): InvoiceLine {
  const qty = Number(raw?.qty ?? raw?.quantity ?? 1);
  const unit = Number(raw?.unit_price_cents ?? (qty ? Number(raw?.amount_cents ?? 0) / qty : 0));
  return { description: String(raw?.description ?? ""), qty, unit_price_cents: Math.round(unit), tax_rate: Number(raw?.tax_rate ?? 0) };
}

export function invoiceTotals(lines: InvoiceLine[]) {
  let net = 0;
  let tax = 0;
  for (const l of lines) {
    const n = Math.round(l.qty * l.unit_price_cents);
    net += n;
    tax += Math.round((n * l.tax_rate) / 100);
  }
  return { net_cents: net, tax_cents: tax, total_cents: net + tax };
}

/**
 * What accounting software usually needs before it can issue a UAE e-invoice.
 * A checklist for staff, not a validation of the official field list.
 */
export function missingForEInvoice(seller: Record<string, string>, buyer: Record<string, string>) {
  const need = ["legal_name", "trn", "peppol_id", "address"];
  const label = (k: string) => BILLING_FIELDS.find((f) => f.key === k)!.label;
  return {
    seller: [...need, "trade_licence"].filter((k) => !seller[k]).map(label),
    buyer: need.filter((k) => !buyer[k]).map(label),
  };
}
