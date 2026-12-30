// Phase 8 — Data portability: CSV export & import for contacts/pipeline.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { normalizeStage } from "./stages";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

function csvEscape(v: any): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toCsv(rows: any[], columns: { key: string; label: string }[]): string {
  const head = columns.map((c) => csvEscape(c.label)).join(",");
  const body = rows
    .map((r) =>
      columns
        .map((c) => {
          const v = r[c.key];
          if (Array.isArray(v)) return csvEscape(v.join("|"));
          if (v && typeof v === "object") return csvEscape(JSON.stringify(v));
          return csvEscape(v);
        })
        .join(","),
    )
    .join("\n");
  return head + "\n" + body;
}

export const exportContactsCsv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data, error } = await supabase
      .from("contacts")
      .select(
        "name,phone,email,channel,lead_stage,qualification,lead_score,lead_priority,lead_source,campaign_name,service_interest,deal_value,tags,assigned_agent,last_contacted_at,next_followup_at,created_at",
      )
      .eq("owner_id", userId)
      .order("created_at", { ascending: false })
      .limit(5000);
    if (error) throw new Error(error.message);
    const csv = toCsv(data ?? [], [
      { key: "name", label: "Name" },
      { key: "phone", label: "Phone" },
      { key: "email", label: "Email" },
      { key: "channel", label: "Channel" },
      { key: "lead_stage", label: "Stage" },
      { key: "qualification", label: "Qualification" },
      { key: "lead_score", label: "Score" },
      { key: "lead_priority", label: "Priority" },
      { key: "lead_source", label: "Source" },
      { key: "campaign_name", label: "Campaign" },
      { key: "service_interest", label: "Service Interest" },
      { key: "deal_value", label: "Deal Value" },
      { key: "tags", label: "Tags" },
      { key: "assigned_agent", label: "Assigned Agent" },
      { key: "last_contacted_at", label: "Last Contacted" },
      { key: "next_followup_at", label: "Next Follow-up" },
      { key: "created_at", label: "Created" },
    ]);
    return { csv, filename: `contacts-${new Date().toISOString().slice(0, 10)}.csv`, count: data?.length ?? 0 };
  });

export const exportPipelineCsv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data, error } = await supabase
      .from("contacts")
      .select("name,phone,email,lead_stage,lead_score,deal_value,assigned_agent,lead_source,campaign_name,next_followup_at,last_contacted_at,updated_at")
      .eq("owner_id", userId)
      .not("lead_stage", "is", null)
      .order("updated_at", { ascending: false })
      .limit(5000);
    if (error) throw new Error(error.message);
    const csv = toCsv(data ?? [], [
      { key: "name", label: "Name" },
      { key: "phone", label: "Phone" },
      { key: "email", label: "Email" },
      { key: "lead_stage", label: "Stage" },
      { key: "lead_score", label: "Score" },
      { key: "deal_value", label: "Deal Value" },
      { key: "assigned_agent", label: "Assigned Agent" },
      { key: "lead_source", label: "Source" },
      { key: "campaign_name", label: "Campaign" },
      { key: "next_followup_at", label: "Next Follow-up" },
      { key: "last_contacted_at", label: "Last Contacted" },
      { key: "updated_at", label: "Updated" },
    ]);
    return { csv, filename: `pipeline-${new Date().toISOString().slice(0, 10)}.csv`, count: data?.length ?? 0 };
  });

// ---------- Import ----------

function parseCsv(text: string): { headers: string[]; rows: Record<string, string>[] } {
  // Minimal RFC-4180 parser (quoted fields, escaped quotes, CRLF tolerant)
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else {
      if (c === '"') inQuotes = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
      else if (c === "\r") { /* skip */ }
      else field += c;
    }
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return { headers: [], rows: [] };
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const out = rows.slice(1).filter((r) => r.some((x) => x.length))
    .map((r) => Object.fromEntries(headers.map((h, idx) => [h, (r[idx] ?? "").trim()])));
  return { headers, rows: out };
}

const importSchema = z.object({ csv: z.string().min(1).max(2_000_000) });

export const importContactsCsv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => importSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { rows } = parseCsv(data.csv);
    if (!rows.length) throw new Error("CSV is empty");

    const pick = (r: Record<string, string>, ...keys: string[]) => {
      for (const k of keys) if (r[k]) return r[k];
      return null;
    };

    const records: any[] = [];
    const errors: string[] = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const phone = pick(r, "phone", "phone number", "mobile", "whatsapp");
      if (!phone) { errors.push(`Row ${i + 2}: missing phone`); continue; }
      const tagsRaw = pick(r, "tags", "tag");
      records.push({
        owner_id: userId,
        phone: phone.replace(/\s+/g, ""),
        name: pick(r, "name", "full name", "contact name"),
        email: pick(r, "email", "email address"),
        channel: pick(r, "channel") ?? "whatsapp",
        lead_stage: normalizeStage(pick(r, "stage", "lead_stage")),
        qualification: pick(r, "qualification") ?? "new",
        lead_score: Number(pick(r, "score", "lead_score") ?? 0) || 0,
        lead_priority: pick(r, "priority", "lead_priority") ?? "normal",
        lead_source: pick(r, "source", "lead_source"),
        campaign_name: pick(r, "campaign", "campaign_name"),
        service_interest: pick(r, "service interest", "service_interest", "service"),
        deal_value: Number(pick(r, "deal value", "deal_value", "value") ?? 0) || 0,
        tags: tagsRaw ? tagsRaw.split(/[|,;]/).map((t) => t.trim()).filter(Boolean) : [],
        notes: pick(r, "notes", "note"),
      });
    }

    if (!records.length) throw new Error(`No valid rows. ${errors[0] ?? ""}`);

    // Upsert by (owner_id, phone) — phones are unique per workspace in practice; do per-row upsert
    let inserted = 0, updated = 0;
    for (const rec of records) {
      const { data: existing } = await supabase
        .from("contacts").select("id").eq("owner_id", userId).eq("phone", rec.phone).maybeSingle();
      if (existing?.id) {
        await supabase.from("contacts").update(rec).eq("id", existing.id);
        updated++;
      } else {
        const { error } = await supabase.from("contacts").insert(rec);
        if (error) errors.push(`Row ${rec.phone}: ${error.message}`);
        else inserted++;
      }
    }
    return { inserted, updated, errors: errors.slice(0, 10), total: records.length };
  });
