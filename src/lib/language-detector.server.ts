// Lightweight, dependency-free language detector for inbound chat messages.
// Returns ISO 639-1 code + confidence (0..1). Designed for short WhatsApp texts.
//
// Strategy:
//   1. Script detection by Unicode ranges (Arabic, Devanagari, Hebrew, Cyrillic, CJK, Thai).
//      Arabic script is shared by ar/fa/ur — disambiguate by distinctive letters.
//   2. For Latin-script text: stopword frequency match against en/fr/de/es/it/pt/nl/tr/id/hi-romanized.

export type LangCode =
  | "en" | "ur" | "ar" | "fa" | "hi" | "fr" | "de" | "es" | "it" | "pt"
  | "nl" | "tr" | "id" | "ru" | "uk" | "he" | "th" | "zh" | "ja" | "ko" | "und";

export type ScriptCode = "arabic" | "latin" | "devanagari" | "gujarati" | "gurmukhi" | "cyrillic" | "hebrew" | "thai" | "cjk" | "hangul" | "und";

export type LangResult = {
  code: LangCode;
  confidence: number; // 0..1
  name: string;
  script: ScriptCode;
};

const LANG_NAMES: Record<LangCode, string> = {
  en: "English", ur: "Urdu", ar: "Arabic", fa: "Persian", hi: "Hindi",
  fr: "French", de: "German", es: "Spanish", it: "Italian", pt: "Portuguese",
  nl: "Dutch", tr: "Turkish", id: "Indonesian", ru: "Russian", uk: "Ukrainian",
  he: "Hebrew", th: "Thai", zh: "Chinese", ja: "Japanese", ko: "Korean", und: "Unknown",
};

const STOPWORDS: Record<Exclude<LangCode, "und">, string[]> = {
  en: ["the","is","you","are","and","to","of","in","for","this","that","please","hello","hi","thanks","can","would","i","we","my"],
  fr: ["le","la","les","est","vous","et","pour","de","un","une","bonjour","merci","oui","non","je","nous","mais","avec"],
  de: ["der","die","das","ist","und","sie","ich","nicht","ein","eine","hallo","danke","bitte","mit","für","auf","wir"],
  es: ["el","la","los","las","es","de","y","para","un","una","hola","gracias","por","favor","si","no","yo","nosotros"],
  it: ["il","la","è","di","e","un","una","ciao","grazie","per","sono","mi","ti","noi","voi","ma","con"],
  pt: ["o","a","os","as","é","de","e","para","um","uma","olá","obrigado","por","favor","sim","não","eu","nós"],
  nl: ["de","het","is","en","ik","je","een","niet","wat","hoi","hallo","bedankt","alstublieft","met","voor"],
  tr: ["ve","bir","bu","ne","için","ile","merhaba","teşekkür","evet","hayır","ben","sen","biz","var","yok"],
  id: ["yang","dan","di","ke","dari","untuk","ini","itu","saya","kamu","kami","halo","terima","kasih","tidak","ada"],
  hi: ["hai","kya","aap","mein","main","hum","kar","raha","rahi","please","theek","achha","nahi","haan","kaise"],
  // Below are also handled by script detection but kept for completeness:
  ur: [], ar: [], fa: [], ru: [], uk: [], he: [], th: [], zh: [], ja: [], ko: [], en_dup: [] as any,
} as any;

const ROMAN_URDU = new Set([
  "hai","hain","kya","kia","aap","ap","mein","main","mujhe","muje","hum","ham","kar","karo","kro","krna","karna",
  "raha","rahi","rha","rhi","theek","thik","acha","achha","nahi","nai","ni","haan","han","kaise","kese","kaisa",
  "ka","ki","ke","ko","se","sy","par","py","yeh","ye","woh","wo","bhai","janab","shukriya","mera","meri","mere",
  "tum","apka","apki","chahiye","chahye","batao","btao","bata","kab","kahan","kitna","kitne","sakta","sakte","hoon","hon",
  "assalam","salam","walaikum","ji","jee","abhi","phir","bhi","lekin","magar","aur","or","wala","wali",
]);

/** Count of distinctive Roman Urdu tokens in text. */
export function romanUrduScore(text: string): number {
  const tokens = (text || "").toLowerCase().replace(/[^\p{L}\s']/gu, " ").split(/\s+/).filter(Boolean);
  let n = 0;
  for (const t of tokens) if (ROMAN_URDU.has(t)) n++;
  return n;
}

function hasRange(s: string, lo: number, hi: number): number {
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c >= lo && c <= hi) n++;
  }
  return n;
}

function arabicScriptVariant(s: string): { code: LangCode; confidence: number } {
  // Distinctive letters
  const urduOnly = /[ٹڈڑںھہےۓڭپچژکگ]/g;     // includes Urdu-specific shapes
  const persianOnly = /[پچژگ]/g;               // Persian-specific
  const urduMatches = (s.match(urduOnly) || []).length;
  const persianMatches = (s.match(persianOnly) || []).length;
  // Urdu strongest: ے ۓ ٹ ڈ ڑ ں
  if (/[ٹڈڑںےۓ]/.test(s)) return { code: "ur", confidence: 0.92 };
  if (persianMatches > 0 && urduMatches === persianMatches) return { code: "fa", confidence: 0.85 };
  // Fall through: assume Arabic
  return { code: "ar", confidence: 0.88 };
}

function scoreLatinLanguage(text: string): { code: LangCode; confidence: number } {
  const tokens = text.toLowerCase().replace(/[^\p{L}\s']/gu, " ").split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { code: "und", confidence: 0 };
  const candidates: Array<Exclude<LangCode, "und">> = ["en","fr","de","es","it","pt","nl","tr","id","hi"];
  let bestCode: LangCode = "en";
  let bestHits = 0;
  for (const code of candidates) {
    const sw = STOPWORDS[code] || [];
    if (!sw.length) continue;
    let hits = 0;
    for (const t of tokens) if (sw.includes(t)) hits++;
    if (hits > bestHits) { bestHits = hits; bestCode = code; }
  }
  // German umlauts / French accents / Spanish ñ as boosters
  if (/[äöüß]/i.test(text)) { if (bestCode !== "de") bestHits = Math.max(bestHits, 2); bestCode = "de"; }
  else if (/[ñ¿¡]/i.test(text)) { bestCode = "es"; bestHits = Math.max(bestHits, 2); }
  else if (/[àâçéèêëîïôûùüÿœæ]/i.test(text)) { if (bestHits < 2) bestCode = "fr"; bestHits = Math.max(bestHits, 2); }
  else if (/[ãõáâêíóôúç]/i.test(text)) { if (bestHits < 2) bestCode = "pt"; bestHits = Math.max(bestHits, 2); }
  else if (/[şğıİçö]/i.test(text)) { bestCode = "tr"; bestHits = Math.max(bestHits, 2); }
  const confidence = Math.min(1, bestHits / Math.max(3, Math.min(tokens.length, 8)));
  // If zero stopword hits and short text, default English with low confidence
  if (bestHits === 0) return { code: "en", confidence: tokens.length >= 3 ? 0.4 : 0.25 };
  return { code: bestCode, confidence: Math.max(0.5, confidence) };
}

export function detectLanguage(rawText: string): LangResult {
  const text = (rawText || "").trim();
  if (!text || text.length < 2) return { code: "und", confidence: 0, name: LANG_NAMES.und, script: "und" };

  const len = [...text].length;
  // Script-based detections
  const arab = hasRange(text, 0x0600, 0x06FF) + hasRange(text, 0x0750, 0x077F) + hasRange(text, 0xFB50, 0xFDFF) + hasRange(text, 0xFE70, 0xFEFF);
  if (arab / len > 0.3) {
    const v = arabicScriptVariant(text);
    return { code: v.code, confidence: v.confidence, name: LANG_NAMES[v.code], script: "arabic" };
  }
  // Gujarati / Gurmukhi script: STT writes Karachi Memoni / Punjabi this way. Never map to
  // Gujarati — return "und" so the stored language is untouched; the dialect classifier decides.
  const guj = hasRange(text, 0x0A80, 0x0AFF);
  if (guj / len > 0.2) return { code: "und", confidence: 0, name: LANG_NAMES.und, script: "gujarati" };
  const gur = hasRange(text, 0x0A00, 0x0A7F);
  if (gur / len > 0.2) return { code: "und", confidence: 0, name: LANG_NAMES.und, script: "gurmukhi" };
  const deva = hasRange(text, 0x0900, 0x097F);
  if (deva / len > 0.3) return { code: "hi", confidence: 0.95, name: LANG_NAMES.hi, script: "devanagari" };
  const hebr = hasRange(text, 0x0590, 0x05FF);
  if (hebr / len > 0.3) return { code: "he", confidence: 0.95, name: LANG_NAMES.he, script: "hebrew" };
  const cyr = hasRange(text, 0x0400, 0x04FF);
  if (cyr / len > 0.3) {
    if (/[іїєґІЇЄҐ]/.test(text)) return { code: "uk", confidence: 0.9, name: LANG_NAMES.uk, script: "cyrillic" };
    return { code: "ru", confidence: 0.9, name: LANG_NAMES.ru, script: "cyrillic" };
  }
  const thai = hasRange(text, 0x0E00, 0x0E7F);
  if (thai / len > 0.3) return { code: "th", confidence: 0.95, name: LANG_NAMES.th, script: "thai" };
  const cjkHiragana = hasRange(text, 0x3040, 0x309F);
  const cjkKatakana = hasRange(text, 0x30A0, 0x30FF);
  if ((cjkHiragana + cjkKatakana) / len > 0.1) return { code: "ja", confidence: 0.9, name: LANG_NAMES.ja, script: "cjk" };
  const hangul = hasRange(text, 0xAC00, 0xD7AF);
  if (hangul / len > 0.3) return { code: "ko", confidence: 0.95, name: LANG_NAMES.ko, script: "hangul" };
  const cjk = hasRange(text, 0x4E00, 0x9FFF);
  if (cjk / len > 0.3) return { code: "zh", confidence: 0.9, name: LANG_NAMES.zh, script: "cjk" };

  // Latin fallback. Note: "hi" stopwords (hai, kya, aap, main, nahi, haan…) are
  // ALSO Roman Urdu. Without Devanagari script we cannot distinguish reliably,
  // so we always classify Latin Hindi-token text as Urdu (Roman Urdu) — this is
  // the safer default for our user base. True Hindi is only returned when
  // Devanagari script is detected above.
  const r = scoreLatinLanguage(text);
  const ru = romanUrduScore(text);
  const tokenCount = text.split(/\s+/).filter(Boolean).length;
  if (ru >= 2 || (ru >= 1 && tokenCount <= 3 && r.confidence < 0.6)) {
    return { code: "ur", confidence: Math.max(0.6, Math.min(0.95, ru / Math.max(3, Math.min(tokenCount, 8)))), name: LANG_NAMES.ur, script: "latin" };
  }
  const code: LangCode = r.code === "hi" ? "ur" : r.code;
  return { code, confidence: r.confidence, name: LANG_NAMES[code], script: "latin" };
}

// Update sticky language on a conversation. Only switches when the new detection
// is high-confidence AND differs from the stored language for at least 5 chars.
export function shouldUpdateConversationLanguage(
  current: { language?: string | null; language_confidence?: number | null },
  next: LangResult,
  textLen: number,
): boolean {
  if (next.code === "und") return false;
  if (!current.language) return next.confidence >= 0.5;
  if (current.language === next.code) {
    // Refresh stored confidence/script when the latest signal is at least as strong.
    return next.confidence >= (Number(current.language_confidence) || 0);
  }
  // Never auto-switch to Hindi from a non-Devanagari signal — Roman text shared
  // with Urdu must not flip an Urdu conversation to Hindi.
  if (next.code === "hi" && next.script !== "devanagari") return false;
  // Language switch — require strong signal
  // Language switch — accept on moderate confidence so the conversation always
  // tracks the customer's most recent language.
  return next.confidence >= 0.5 && textLen >= 2;
}

export function languageInstruction(code: string | null | undefined, script?: string | null): string {
  if (!code || code === "und") return "";
  const name = (LANG_NAMES as any)[code] || code;
  const styleHint =
    script === "latin" && (code === "ur" || code === "hi" || code === "ar" || code === "fa")
      ? `\n- The customer is writing in ROMAN ${name.toUpperCase()} (Latin letters, not native script). You MUST reply in Roman ${name} too — DO NOT use ${name === "Urdu" || name === "Hindi" ? "Devanagari/Arabic" : "native"} script.`
      : script === "arabic" && (code === "ur" || code === "ar" || code === "fa")
      ? `\n- The customer is writing in native ${name} script. You MUST reply in native ${name} script (do not transliterate to Latin).`
      : script === "devanagari" && code === "hi"
      ? `\n- The customer is writing in Devanagari script. You MUST reply in Devanagari (do not transliterate to Latin).`
      : "";
  return `# LANGUAGE LOCK (highest priority — overrides any other language hint)\n- Detected language hint: ${name} (${code}). You MUST reply in the language the customer actually used.${styleHint}\n- DIALECT MIRRORING: The auto-detector only knows major languages. Read the customer's latest message yourself. If it is a regional language or dialect (e.g. Memoni — Kathiawari Memon language mixing Sindhi, Kutchi and Gujarati; Sindhi; Kutchi; Gujarati; Punjabi; Pashto; Saraiki; Balochi; Hinglish; etc.), reply in THAT SAME language/dialect, same script and same tone/register — not in the detected hint language. If unsure of a word, keep simple words from that dialect rather than switching languages. Voice-note transcripts ([voice] …) of dialects are often written in Urdu/Arabic script — look at the words (e.g. Memoni/Kutchi words like 'chhe', 'aayo', 'kem', 'tame', 'maaro', 'thiyo', 'kero', 'aao', 'nathi') and reply in that dialect. Once the customer has used a dialect in this conversation, keep replying in it until they clearly switch.\n- MEMONI = KARACHI (PAKISTAN) MEMONI: write it in Roman letters (Latin script, like Roman Urdu), the way Karachi Memons chat on WhatsApp, with Urdu loan-words mixed in. NEVER use Gujarati script and never write Indian/Gujarati-style Gujarati. Example style: 'Haji saab, aa kaam aame kari deesu, tame kem chho? Tamaaro business su chhe?'.\n- If the customer switches to a different language in their latest message, switch and reply in that new language and matching script.\n- Never reply in a language the customer has not used in this conversation.\n- Never default to English unless the customer's last messages are in English.\n\n# CONVERSATION FLOW\n- First directly answer or respond to exactly what the customer said (question, greeting, small talk, complaint) in their language and style.\n- Then naturally steer the conversation back toward the business: the services, knowledge base and qualification questions from the agent prompt — one short relevant question or suggestion.\n- Understand the customer's actual question (from voice or text) and answer THAT specifically before anything else.\n- Never ask for the same detail (email, name, phone, budget…) more than once. If you already asked and the customer did not give it, do NOT ask again — continue helping and move to a different relevant topic.`;
}

