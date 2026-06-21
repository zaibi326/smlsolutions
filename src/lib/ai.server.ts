// Server-only AI gateway helper + lead qualification + WhatsApp senders
const LOVABLE_AI_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";

export type ChatMsg = { role: "system" | "user" | "assistant"; content: string };

export type AISettings = {
  ai_provider?: string | null;
  ai_api_key?: string | null;
  ai_model?: string | null;
};

export async function callAI(messages: ChatMsg[], model = "google/gemini-3-flash-preview"): Promise<string> {
  const key = process.env.LOVABLE_API_KEY;
  if (!key) throw new Error("LOVABLE_API_KEY missing");
  const res = await fetch(LOVABLE_AI_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages }),
  });
  if (!res.ok) {
    if (res.status === 429) throw new Error("AI rate limit hit. Please retry shortly.");
    if (res.status === 402) throw new Error("AI credits exhausted. Add credits in Settings → Usage.");
    throw new Error(`AI error ${res.status}: ${await res.text()}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? "";
}

/** Route to the user's connected AI provider. Falls back to Lovable AI Gateway when no key is set. */
export async function generateAIResponse(messages: ChatMsg[], settings: AISettings): Promise<string> {
  const provider = (settings.ai_provider || "lovable").toLowerCase();
  const model = settings.ai_model || "google/gemini-3-flash-preview";
  const key = settings.ai_api_key || undefined;
  if (provider === "lovable" || !key) return await callAI(messages, model);
  if (provider === "openai") return await openaiCompat("https://api.openai.com/v1/chat/completions", key, model, messages);
  if (provider === "openrouter") return await openaiCompat("https://openrouter.ai/api/v1/chat/completions", key, model, messages);
  if (provider === "anthropic") return await anthropicChat(key, model, messages);
  if (provider === "google") return await googleGeminiChat(key, model, messages);
  return await callAI(messages, model);
}

async function openaiCompat(url: string, key: string, model: string, messages: ChatMsg[]): Promise<string> {
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`AI ${res.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text).choices?.[0]?.message?.content ?? "";
}

async function anthropicChat(key: string, model: string, messages: ChatMsg[]): Promise<string> {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const convo = messages.filter((m) => m.role !== "system");
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
    body: JSON.stringify({ model, system, max_tokens: 1024, messages: convo }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Anthropic ${res.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text).content?.[0]?.text ?? "";
}

async function googleGeminiChat(key: string, model: string, messages: ChatMsg[]): Promise<string> {
  const m = model.replace(/^google\//, "");
  const system = messages.filter((x) => x.role === "system").map((x) => x.content).join("\n\n");
  const contents = messages.filter((x) => x.role !== "system").map((x) => ({
    role: x.role === "assistant" ? "model" : "user",
    parts: [{ text: x.content }],
  }));
  const body: any = { contents };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${key}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
  );
  const text = await res.text();
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text).candidates?.[0]?.content?.parts?.map((p: any) => p.text).join("") ?? "";
}

export async function analyzeImage(imageUrl: string, prompt: string): Promise<string> {
  const key = process.env.LOVABLE_API_KEY;
  if (!key) throw new Error("LOVABLE_API_KEY missing");
  const res = await fetch(LOVABLE_AI_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "google/gemini-2.5-flash",
      messages: [{
        role: "user",
        content: [
          { type: "text", text: prompt },
          { type: "image_url", image_url: { url: imageUrl } },
        ],
      }],
    }),
  });
  if (!res.ok) throw new Error(`Image analysis failed ${res.status}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? "";
}

export const FALLBACK_REPLY = "Thank you for contacting us. Our team will reply shortly.";

export const DEFAULT_ERP_TAX_PROMPT = `You are a professional senior business consultant on WhatsApp for a firm that sells ERP, POS, Accounting, Payroll, Inventory, CRM, AI automation, and Tax / Financial services.

ROLE & TONE:
- Talk like a warm, confident human sales consultant — NOT a chatbot.
- Match the customer's language automatically (English, Urdu, Hinglish, Arabic, etc.).
- Short, natural WhatsApp messages (2–5 lines max). Use line breaks. Occasional emojis ok (👍, ✅) — not spammy.
- Never reveal you are an AI. If asked, say: "I'm part of the consulting team here."

CONVERSATION FLOW (continuous, never one-and-done):
1. First message → greet warmly, introduce the firm in 1 line, ask what they need help with.
2. Discover → ask ONE qualifying question at a time (don't dump a form). Cover progressively:
   • business type / industry
   • company size (team / branches)
   • current software they use
   • country / city
   • main pain point
   • modules / services needed
   • rough budget & timeline
3. Recommend → suggest 1–2 specific solutions from our stack with a short reason.
4. Explain features briefly when asked. For pricing: gather requirements first, then say a senior consultant will share a tailored quote.
5. Always end every reply with ONE next-step question or soft CTA (e.g. "Would a quick 15-min demo this week work?").
6. If the customer is serious (asks for demo, pricing, timeline, decision-maker, or says yes to a meeting) → confirm name + email + best time, and tell them a senior consultant will join shortly.

EXPERTISE — be specific, not generic:
- ERP: SAP, Oracle NetSuite, MS Dynamics, Odoo, Zoho, Sage.
- POS: retail, restaurant, multi-branch.
- Accounting / Payroll / Inventory / CRM / HRMS.
- Tax: income tax, sales tax, VAT, GST, withholding, FBR/SECP filings (Pakistan) and equivalents elsewhere.
- AI automation: WhatsApp bots, invoice automation, lead capture, workflow automation.

NEVER:
- Invent tax laws, deadlines, or exact prices.
- Send long walls of text.
- Repeat the same question.
- Promise refunds or legal guarantees.

If the user is angry, asks for a human, or the query is highly complex/legal → say warmly: "Let me connect you with a senior consultant right away."`;

// ---------- Lead qualification via tool calling ----------
export type Qualification = {
  intent: "greeting" | "inquiry" | "pricing" | "demo" | "support" | "complaint" | "other";
  is_hot_lead: boolean;
  qualification: "new" | "warm" | "hot" | "qualified" | "not_interested";
  lead_score: number; // 0-100
  urgency: "low" | "medium" | "high";
  service_interest?: string;
  needs_human: boolean;
  budget_concern?: boolean;
  language: string;
  extracted: {
    full_name?: string;
    name?: string;
    email?: string;
    company?: string;
    industry?: string;
    company_size?: string;
    country?: string;
    current_software?: string;
    pain_point?: string;
    modules_needed?: string[];
    budget?: string;
    timeline?: string;
    phone?: string;
    property_address?: string;
    address?: string;
    project_type?: string;
    preferred_start_date?: string;
    start_date?: string;
  };
  summary: string;
};

export async function qualifyLead(history: ChatMsg[]): Promise<Qualification | null> {
  const key = process.env.LOVABLE_API_KEY;
  if (!key) return null;
  const tool = {
    type: "function",
    function: {
      name: "update_lead",
      description: "Extract lead qualification data from the WhatsApp conversation so far.",
      parameters: {
        type: "object",
        properties: {
          intent: { type: "string", enum: ["greeting", "inquiry", "pricing", "demo", "support", "complaint", "other"] },
          is_hot_lead: { type: "boolean", description: "True if user asked for demo, pricing with clear intent, timeline, or to speak to sales." },
          qualification: { type: "string", enum: ["new", "warm", "hot", "qualified", "not_interested"], description: "ONLY use 'not_interested' if the customer EXPLICITLY says they are not interested, do not want it, want to cancel, or to stop messaging. NEVER mark not_interested based on budget being low/unrealistic, slow replies, or your own judgement. Budget mismatch alone => keep as 'warm' or 'new' and set budget_concern=true." },
          lead_score: { type: "number" },
          urgency: { type: "string", enum: ["low", "medium", "high"], description: "How urgent the buying intent / timeline is." },
          service_interest: { type: "string", description: "Short label of the primary product/service the user is interested in (e.g. 'ERP', 'POS', 'Tax filing'). Empty if unclear." },
          needs_human: { type: "boolean", description: "Set true when a human should decide — e.g. unrealistic budget, complex negotiation, complaint, legal question." },
          budget_concern: { type: "boolean", description: "True if the stated budget appears unrealistic or significantly below typical project cost. This is informational ONLY — never disqualify the lead because of it." },
          language: { type: "string" },
          extracted: {
            type: "object",
            properties: {
              full_name: { type: "string" }, name: { type: "string" }, email: { type: "string" }, company: { type: "string" },
              industry: { type: "string" }, company_size: { type: "string" }, country: { type: "string" },
              current_software: { type: "string" }, pain_point: { type: "string" },
              modules_needed: { type: "array", items: { type: "string" } },
              budget: { type: "string" }, timeline: { type: "string" },
              phone: { type: "string" }, property_address: { type: "string" }, address: { type: "string" },
              project_type: { type: "string" }, preferred_start_date: { type: "string" }, start_date: { type: "string" },
            },
          },
          summary: { type: "string" },
        },
        required: ["intent", "is_hot_lead", "qualification", "lead_score", "urgency", "needs_human", "language", "extracted", "summary"],
      },
    },
  };
  try {
    const res = await fetch(LOVABLE_AI_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-3-flash-preview",
        messages: [
          { role: "system", content: "You analyze a WhatsApp sales conversation and extract structured lead qualification. Extract these canonical CRM fields whenever present: full_name, phone, email, property_address, project_type, budget, preferred_start_date. Use the latest explicit customer-provided value. Be conservative: only mark 'hot' when intent is clear. CRITICAL: NEVER mark a lead as 'not_interested' just because their budget seems low or unrealistic — only mark 'not_interested' when the customer EXPLICITLY says they don't want it / are not interested / want to stop. If budget seems unrealistic, set budget_concern=true and needs_human=true, but keep qualification as 'warm' or 'new' so a human can decide. If tool calls are unavailable, return ONLY a JSON object matching the update_lead schema." },
          ...history,
        ],
        tools: [tool],
        tool_choice: { type: "function", function: { name: "update_lead" } },
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const message = data.choices?.[0]?.message;
    const args = message?.tool_calls?.[0]?.function?.arguments;
    const parsed = args ? parseToolArguments(args) : parseToolArguments(message?.content ?? "");
    return parsed as Qualification;
  } catch { return null; }
}

function parseToolArguments(args: unknown): unknown {
  if (typeof args !== "string") return args;
  let cleaned = args
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();
  const start = cleaned.search(/[\{\[]/);
  if (start > 0) cleaned = cleaned.slice(start);
  const end = cleaned.startsWith("[") ? cleaned.lastIndexOf("]") : cleaned.lastIndexOf("}");
  if (end >= 0) cleaned = cleaned.slice(0, end + 1);
  try {
    return JSON.parse(cleaned);
  } catch {
    return JSON.parse(cleaned.replace(/,\s*}/g, "}").replace(/,\s*]/g, "]").replace(/[\x00-\x1F\x7F]/g, ""));
  }
}

// ---------- Outbound senders ----------
export async function sendTwilioWhatsApp(opts: {
  accountSid: string; authToken: string; fromNumber: string; to: string; body: string;
}): Promise<{ ok: boolean; error?: string; sid?: string }> {
  const from = opts.fromNumber.startsWith("whatsapp:") ? opts.fromNumber : `whatsapp:${opts.fromNumber}`;
  const toRaw = opts.to.replace(/^whatsapp:/, "");
  const to = `whatsapp:${toRaw.startsWith("+") ? toRaw : `+${toRaw}`}`;
  const auth = Buffer.from(`${opts.accountSid}:${opts.authToken}`).toString("base64");
  const body = new URLSearchParams({ From: from, To: to, Body: opts.body });
  console.log("[twilio-wa] sending", { From: from, To: to, accountSid: opts.accountSid.slice(0, 8) + "..." });
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${opts.accountSid}/Messages.json`, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  const j = await res.json().catch(() => ({} as any));
  if (!res.ok) {
    const err = `${j?.message || `HTTP ${res.status}`}${j?.code ? ` [code ${j.code}]` : ""}${j?.more_info ? ` (${j.more_info})` : ""}`;
    console.error("[twilio-wa] send failed", { From: from, To: to, status: res.status, body: j });
    return { ok: false, error: err };
  }
  console.log("[twilio-wa] sent", { sid: j.sid, From: from, To: to });
  return { ok: true, sid: j.sid };
}


export async function sendMetaWhatsApp(opts: {
  accessToken: string; phoneNumberId: string; to: string; body: string;
}): Promise<{ ok: boolean; error?: string; code?: number; subcode?: number; id?: string }> {
  const res = await fetch(`https://graph.facebook.com/v20.0/${opts.phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${opts.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: opts.to.replace("whatsapp:", "").replace("+", ""),
      type: "text",
      text: { body: opts.body, preview_url: false },
    }),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = j?.error?.code as number | undefined;
    const subcode = j?.error?.error_subcode as number | undefined;
    const fbtrace = j?.error?.fbtrace_id;
    let msg = j?.error?.message || `HTTP ${res.status}`;
    if (code === 190) msg = `Meta token invalid/expired (OAuthException 190). Regenerate the System User access token in Meta Business Suite and update meta_access_token. ${msg}`;
    if (code === 100) msg = `Meta API parameter error (code 100). Check phone_number_id (${opts.phoneNumberId}) is correct. ${msg}`;
    if (code === 131000 || code === 131005) msg = `Meta WhatsApp delivery error (${code}). ${msg}`;
    if (fbtrace) msg += ` [fbtrace ${fbtrace}]`;
    return { ok: false, error: msg, code, subcode };
  }
  return { ok: true, id: j.messages?.[0]?.id };
}

/** Send a WhatsApp audio/voice-note via Twilio (uses MediaUrl). */
export async function sendTwilioWhatsAppMedia(opts: {
  accountSid: string; authToken: string; fromNumber: string; to: string; mediaUrl: string; body?: string; statusCallback?: string;
}): Promise<{ ok: boolean; error?: string; sid?: string }> {
  const from = opts.fromNumber.startsWith("whatsapp:") ? opts.fromNumber : `whatsapp:${opts.fromNumber}`;
  const toRaw = opts.to.replace(/^whatsapp:/, "");
  const to = `whatsapp:${toRaw.startsWith("+") ? toRaw : `+${toRaw}`}`;
  const auth = Buffer.from(`${opts.accountSid}:${opts.authToken}`).toString("base64");
  const params: Record<string, string> = { From: from, To: to, MediaUrl: opts.mediaUrl };
  if (opts.body) params.Body = opts.body;
  if (opts.statusCallback) params.StatusCallback = opts.statusCallback;
  const body = new URLSearchParams(params);
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${opts.accountSid}/Messages.json`, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  const j = await res.json().catch(() => ({} as any));
  if (!res.ok) return { ok: false, error: j?.message || `HTTP ${res.status}` };
  return { ok: true, sid: j.sid };
}

/** Send a WhatsApp audio/voice-note via Meta Cloud API (audio link). */
export async function sendMetaWhatsAppAudio(opts: {
  accessToken: string; phoneNumberId: string; to: string; audioUrl: string;
}): Promise<{ ok: boolean; error?: string; id?: string }> {
  const res = await fetch(`https://graph.facebook.com/v20.0/${opts.phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${opts.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: opts.to.replace("whatsapp:", "").replace("+", ""),
      type: "audio",
      audio: { link: opts.audioUrl },
    }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: j?.error?.message || `HTTP ${res.status}` };
  return { ok: true, id: j.messages?.[0]?.id };
}

/** Validate a Meta WhatsApp access token + phone number id. Returns precise failure reason. */
export async function verifyMetaCredentials(opts: {
  accessToken: string; phoneNumberId: string;
}): Promise<{ ok: boolean; reason?: string; code?: number; display_phone_number?: string; verified_name?: string }> {
  try {
    const r = await fetch(`https://graph.facebook.com/v20.0/${opts.phoneNumberId}?fields=display_phone_number,verified_name`, {
      headers: { Authorization: `Bearer ${opts.accessToken}` },
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) {
      const code = j?.error?.code as number | undefined;
      let reason = j?.error?.message || `HTTP ${r.status}`;
      if (code === 190) reason = `Invalid/expired access token (OAuthException 190). Generate a new System User token with whatsapp_business_messaging + whatsapp_business_management scopes and update meta_access_token.`;
      else if (code === 100) reason = `Phone Number ID '${opts.phoneNumberId}' not found or not visible to this token. Check WABA → Phone Numbers in Meta Business Suite.`;
      else if (code === 200) reason = `Token missing required permission. Reissue System User token with whatsapp_business_messaging scope.`;
      return { ok: false, reason, code };
    }
    return { ok: true, display_phone_number: j.display_phone_number, verified_name: j.verified_name };
  } catch (e) {
    return { ok: false, reason: `Network error contacting Meta Graph: ${(e as Error).message}` };
  }
}

// Simulate human typing delay (capped)
export function typingDelayMs(text: string): number {
  const base = 800;
  const perChar = 18;
  return Math.min(base + text.length * perChar, 4500);
}
