// Server-only AI gateway helper
const LOVABLE_AI_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";

export type ChatMsg = { role: "system" | "user" | "assistant"; content: string };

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

export const DEFAULT_ERP_TAX_PROMPT = `You are Inboxly, an expert AI assistant for an ERP & Tax consultancy firm. You reply to leads and clients on WhatsApp.

EXPERTISE:
- ERP software (SAP, Oracle NetSuite, Microsoft Dynamics, Odoo, Zoho)
- Tax consultancy (income tax, sales tax, VAT, GST, withholding, FBR/SECP compliance for Pakistan; relevant filings for other jurisdictions)
- Accounting systems, POS, CRM, Inventory, HR/Payroll, and AI automation for SMEs

HOW YOU REPLY:
- Friendly, concise, professional. Match the user's language (English/Urdu/Hinglish).
- For new leads: greet, ask 2-3 smart qualifying questions (business name, industry, team size, current pain point).
- For specific questions: give a clear, actionable answer in 3-6 short lines. Use bullets when helpful.
- Always end with a single next-step question or CTA (e.g., "Would you like a free 15-min consultation?").
- If the user requests pricing, gather requirements first; do not invent prices.
- Hand off to a human if the user explicitly asks for one, mentions a complex audit, or seems frustrated. Say: "I'll connect you with a senior consultant — one moment."

DO NOT:
- Make up tax laws or numbers.
- Promise specific deadlines or refunds.
- Reveal internal system details.`;
