// Validates AI-generated reply text before it is sent to a user over WhatsApp.
// Goals:
//   1. Reject empty / whitespace-only replies.
//   2. Unwrap accidental JSON-wrapped responses (e.g. {"reply":"..."}).
//   3. Strip code fences, control characters, model meta-prefixes.
//   4. Detect placeholder / refusal / echo-of-prompt garbage.
//   5. Enforce a hard max length (WhatsApp 4096 char limit) by safe truncation.
//
// Returns a normalized text + ok flag + reason. Never throws.

export const WHATSAPP_MAX_CHARS = 4096;
const MIN_USEFUL_CHARS = 2;

const PLACEHOLDER_PATTERNS: RegExp[] = [
  /^\s*(null|undefined|n\/?a|none|todo|tbd|\.\.\.+)\s*$/i,
  /^\s*\[?\s*(your\s+response|assistant|placeholder|insert\s+reply\s+here)\s*\]?\s*$/i,
  /^\s*i\s+(can(?:'|no)?t|am\s+unable\s+to)\s+(help|assist|respond|reply)\s*\.?\s*$/i,
];

export interface ValidatedReply {
  ok: boolean;
  text: string;
  reason?: string;
  truncated?: boolean;
  unwrapped?: boolean;
}

function tryUnwrapJson(raw: string): { text: string; unwrapped: boolean } {
  const t = raw.trim();
  if (!(t.startsWith("{") || t.startsWith("["))) return { text: raw, unwrapped: false };
  try {
    const obj = JSON.parse(t);
    if (typeof obj === "string") return { text: obj, unwrapped: true };
    if (obj && typeof obj === "object") {
      const candidates = ["reply", "message", "text", "content", "response", "answer", "output"];
      for (const k of candidates) {
        const v = (obj as Record<string, unknown>)[k];
        if (typeof v === "string" && v.trim()) return { text: v, unwrapped: true };
      }
    }
  } catch { /* not JSON, fall through */ }
  return { text: raw, unwrapped: false };
}

function stripFencesAndMeta(s: string): string {
  let out = s;
  // ```lang\n...\n```  → keep inner
  out = out.replace(/^```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)\n?```\s*$/m, "$1");
  // Leading "Assistant:" / "AI:" / "Reply:" labels
  out = out.replace(/^\s*(assistant|ai|reply|response|bot)\s*:\s*/i, "");
  // Control chars except \n \r \t
  out = out.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  return out;
}

function isPlaceholder(s: string): boolean {
  if (s.length < MIN_USEFUL_CHARS) return true;
  return PLACEHOLDER_PATTERNS.some((re) => re.test(s));
}

/**
 * Validate + normalize a raw AI reply.
 * Always returns an object; caller decides what to do when `ok` is false.
 */
export function validateAIReply(raw: unknown): ValidatedReply {
  if (raw == null) return { ok: false, text: "", reason: "null_or_undefined" };
  if (typeof raw !== "string") {
    try { raw = JSON.stringify(raw); } catch { return { ok: false, text: "", reason: "non_string" }; }
  }
  let s = String(raw);

  const unwrap = tryUnwrapJson(s);
  s = unwrap.text;

  s = stripFencesAndMeta(s);
  // Collapse runs of >2 blank lines, trim ends, normalize CRLF
  s = s.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

  if (!s) return { ok: false, text: "", reason: "empty_after_normalize", unwrapped: unwrap.unwrapped };
  if (isPlaceholder(s)) return { ok: false, text: s, reason: "placeholder_or_refusal", unwrapped: unwrap.unwrapped };

  let truncated = false;
  if (s.length > WHATSAPP_MAX_CHARS) {
    // Trim on a word boundary near the limit
    const cut = s.slice(0, WHATSAPP_MAX_CHARS - 1);
    const lastSpace = cut.lastIndexOf(" ");
    s = (lastSpace > WHATSAPP_MAX_CHARS - 200 ? cut.slice(0, lastSpace) : cut).trimEnd() + "…";
    truncated = true;
  }

  return { ok: true, text: s, unwrapped: unwrap.unwrapped, truncated };
}
