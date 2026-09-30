// Pakistani language / dialect classifier for customer messages (text or voice transcripts).
// Pure + deterministic: all state (history, prior preference, phone) is passed in per
// conversation, so one tenant/customer can never influence another.
//
// Key rule: we NEVER output "gujarati". Memoni (Karachi/Pakistan) shares vocabulary with
// Gujarati; Gujarati-script or Gujarati-looking words in a Pakistani context are Memoni.

export type Dialect =
  | "english" | "urdu" | "roman_urdu" | "memoni" | "sindhi" | "punjabi" | "pashto" | "balochi"
  | "mixed_urdu_english" | "mixed_memoni_urdu" | "mixed_memoni_english" | "other";

export type DialectSource = "voice" | "text" | "voice+text" | "history" | "none";

export type DialectResult = {
  dialect: Dialect;
  confidence: number;          // 0..1
  script: "latin" | "arabic" | "gujarati" | "gurmukhi" | "devanagari" | "other";
  source: DialectSource;
  needsClarification: boolean; // true only when genuinely ambiguous and no usable history
  reason: string;
};

export type DialectInput = {
  voiceText?: string;          // transcripts of voice notes in this turn
  text?: string;               // typed text in this turn
  history?: string[];          // earlier inbound messages from THIS conversation only
  prior?: { dialect?: string | null; confidence?: number | null } | null;
  phone?: string | null;       // customer phone (E.164 or digits) for Pakistan context
};

export const DIALECT_LABELS: Record<Dialect, string> = {
  english: "English", urdu: "Urdu", roman_urdu: "Roman Urdu", memoni: "Memoni",
  sindhi: "Sindhi", punjabi: "Punjabi", pashto: "Pashto", balochi: "Balochi",
  mixed_urdu_english: "Urdu + English", mixed_memoni_urdu: "Memoni + Urdu",
  mixed_memoni_english: "Memoni + English", other: "Other",
};

const set = (s: string) => new Set(s.split(/\s+/).filter(Boolean));

// Distinctive Roman-script vocabulary. Words shared with Urdu are deliberately excluded.
const LEX: Record<"memoni" | "sindhi" | "punjabi" | "pashto" | "balochi" | "urdu" | "english", Set<string>> = {
  memoni: set(`chhe che chhu chho cho leshe lese chhiye chhe? aayo ayo aayi kem kemcho tame tamaaro tamaro tamari tamne tane tanne
    maaro maro mari mane amaaro amaro aame ame hun hu su shu nathi nathu thiyo thayo thai thase kero keri kari
    kariye karjo deesu desu disu aavo aavjo jaavo jaajo saaru saru hato hati hoy pan etlo ketlo ketla ketli kyare
    aaje kaale kale joiye joie joye apjo aapjo aapo ghanu bov bau moklo mokli moklu samjhayo samjhay barabar
    kidhu kidho levu devu gamse gamshe chalse chalshe bhaijaan vaat vaato`),
  sindhi: set(`aahe aahyo aahiyan aahin aahyan aaun aaon maan toon tawhan tahan tunhinjo muhinjo kehro kahiro
    hitey hite huty hute sutho saain sain kayo kando kandas thindo thindi aahiyo ahyo ahe wari chhaa chha
    kujh kujhu achhe achho paisa? maalum`),
  punjabi: set(`tussi tusi kithe kidda kiddan menu mainu tenu tainu sanu saanu changa changi kareya gal gallan
    sadda sada tuhada twada kinna kinne ithe othe vekh dasso daso paaji paji oye haige hunda hundi karda kardi
    jaanda aanda kiven kive nai`),
  pashto: set(`sanga tsanga sta za zma zama dera manana khair sha shta nishta kawam kom raza larsha yam yee tsa
    ghwaram wror pakhair pukhair staray starey mehrabani wakra tha tah kho khu da che? ao wo`),
  balochi: set(`chon chone shuma gushtag kanag washen washe jawan jwan hawar tao mani mana kanan kanyn bayad
    wati guda pakir`),
  urdu: set(`hai hain kya kia aap ap mein mujhe muje hum ham karo karna raha rahi theek thik acha achha nahi nahin
    haan kaise kaisa ka ki ke ko se par yeh ye woh wo shukriya mera meri mere tum apka apki chahiye batao bata
    kab kahan kitna kitne sakta sakte hoon assalam salam walaikum ji jee abhi phir bhi lekin magar aur wala wali
    kaam bhai sahab`),
  english: set(`the is you are and to of in for this that please hello hi thanks thank can would i we my your
    what how when price service business need want it with do does have about website`),
};

// Native-script markers
const SINDHI_LETTERS = /[ڄڃڇڊڌڍڏڙڦڪڳڻٻڀٺٿ]/g;
const PASHTO_LETTERS = /[ټډړښږځڅڼۍې]/g;
const ARABIC_RANGE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/g;
const GUJARATI_RANGE = /[\u0A80-\u0AFF]/g;
const GURMUKHI_RANGE = /[\u0A00-\u0A7F]/g;
const DEVANAGARI_RANGE = /[\u0900-\u097F]/g;

function count(re: RegExp, s: string) { return (s.match(re) || []).length; }

function tokens(s: string): string[] {
  return (s || "").toLowerCase().replace(/[^\p{L}\s']/gu, " ").split(/\s+/).filter(Boolean);
}

function isPakistani(phone?: string | null) {
  const d = (phone || "").replace(/\D/g, "");
  return d.startsWith("92") || d.startsWith("03");
}

function priorDialect(p: DialectInput["prior"]): Dialect | null {
  const d = (p?.dialect || "") as Dialect;
  return d && d in DIALECT_LABELS ? d : null;
}

type Scored = { dialect: Dialect; confidence: number; script: DialectResult["script"]; reason: string; strong: boolean };

/** Classify a single piece of text (no history). */
export function scoreText(raw: string, ctx: { phone?: string | null; prior?: Dialect | null } = {}): Scored | null {
  const text = (raw || "").trim();
  if (text.length < 2) return null;
  const chars = [...text].length;
  const pk = isPakistani(ctx.phone) || (ctx.prior != null && ctx.prior !== "english" && ctx.prior !== "other");

  // ---- Native scripts
  const guj = count(GUJARATI_RANGE, text);
  if (guj / chars > 0.2) {
    // Root-cause guard: STT writes Memoni in Gujarati script. In a Pakistani context
    // (or with a Memoni history) this is Memoni — never Gujarati.
    const memoniHistory = ctx.prior === "memoni" || ctx.prior === "mixed_memoni_urdu" || ctx.prior === "mixed_memoni_english";
    if (pk || memoniHistory) return { dialect: "memoni", confidence: memoniHistory ? 0.85 : 0.7, script: "gujarati", reason: "gujarati-script transcript in Pakistani context → Memoni", strong: true };
    return { dialect: "other", confidence: 0.3, script: "gujarati", reason: "gujarati-script, no Pakistani context", strong: false };
  }
  if (count(GURMUKHI_RANGE, text) / chars > 0.2) return { dialect: "punjabi", confidence: 0.85, script: "gurmukhi", reason: "gurmukhi script", strong: true };
  const arab = count(ARABIC_RANGE, text);
  if (arab / chars > 0.3) {
    const sd = count(SINDHI_LETTERS, text), ps = count(PASHTO_LETTERS, text);
    if (sd >= 2 && sd >= ps) return { dialect: "sindhi", confidence: Math.min(0.95, 0.6 + sd * 0.08), script: "arabic", reason: `sindhi letters x${sd}`, strong: true };
    if (ps >= 2) return { dialect: "pashto", confidence: Math.min(0.95, 0.6 + ps * 0.08), script: "arabic", reason: `pashto letters x${ps}`, strong: true };
    return { dialect: "urdu", confidence: 0.9, script: "arabic", reason: "urdu/arabic script", strong: true };
  }
  if (count(DEVANAGARI_RANGE, text) / chars > 0.3) {
    // Pakistani speech mis-scripted by STT — spoken Urdu.
    return { dialect: "urdu", confidence: 0.6, script: "devanagari", reason: "devanagari transcript treated as Urdu", strong: false };
  }

  // ---- Latin script: score whole-message vocabulary (not single words)
  const toks = tokens(text);
  if (toks.length === 0) return null;
  const hits: Record<string, number> = {};
  const distinct: Record<string, Set<string>> = {};
  for (const k of Object.keys(LEX)) { hits[k] = 0; distinct[k] = new Set(); }
  for (const t of toks) {
    for (const [k, lex] of Object.entries(LEX)) {
      if (lex.has(t)) { hits[k]++; distinct[k].add(t); }
    }
  }
  const d = (k: string) => distinct[k].size;
  const regional = (["memoni", "sindhi", "punjabi", "pashto", "balochi"] as const)
    .map((k) => ({ k, n: d(k) })).sort((a, b) => b.n - a.n);
  const topRegional = regional[0];
  const urduN = d("urdu"), enN = d("english");
  const coverage = (n: number) => Math.min(1, n / Math.max(2, Math.min(toks.length, 6)));

  // A regional language needs ≥2 distinct markers (or 1 marker in a very short message
  // that matches the established history) — never decided from one ambiguous word.
  const regionalOk = topRegional.n >= 2 || (topRegional.n === 1 && toks.length <= 4 && ctx.prior && ctx.prior.startsWith(topRegional.k));
  if (regionalOk && topRegional.n >= (regional[1]?.n ?? 0)) {
    const k = topRegional.k;
    const conf = Math.max(0.55, Math.min(0.95, 0.45 + coverage(topRegional.n) * 0.5));
    if (k === "memoni") {
      if (urduN >= 2 && urduN >= topRegional.n - 1) return { dialect: "mixed_memoni_urdu", confidence: conf, script: "latin", reason: `memoni x${topRegional.n} + urdu x${urduN}`, strong: true };
      if (enN >= 2 && enN >= topRegional.n - 1) return { dialect: "mixed_memoni_english", confidence: conf, script: "latin", reason: `memoni x${topRegional.n} + english x${enN}`, strong: true };
    }
    return { dialect: k, confidence: conf, script: "latin", reason: `${k} markers x${topRegional.n}`, strong: true };
  }

  if (urduN >= 2 && enN >= 2 && enN / (urduN + enN) >= 0.3) {
    return { dialect: "mixed_urdu_english", confidence: Math.min(0.9, 0.5 + coverage(urduN + enN) * 0.4), script: "latin", reason: `urdu x${urduN} + english x${enN}`, strong: true };
  }
  if (urduN >= 2 || (urduN === 1 && toks.length <= 3 && enN === 0)) {
    return { dialect: "roman_urdu", confidence: Math.min(0.95, 0.5 + coverage(urduN) * 0.45), script: "latin", reason: `roman urdu x${urduN}`, strong: urduN >= 2 };
  }
  if (enN >= 1) {
    return { dialect: "english", confidence: Math.min(0.95, 0.45 + coverage(enN) * 0.5), script: "latin", reason: `english x${enN}`, strong: enN >= 2 };
  }
  return { dialect: "other", confidence: 0.2, script: "latin", reason: "no known markers", strong: false };
}

const CONFIDENT = 0.6;

/** Full classification: current turn first (voice beats text), then history, then prior preference. */
export function classifyDialect(input: DialectInput): DialectResult {
  const prior = priorDialect(input.prior);
  const priorConf = Number(input.prior?.confidence) || 0;
  const ctx = { phone: input.phone, prior };
  const voice = input.voiceText?.trim() ? scoreText(input.voiceText, ctx) : null;
  const text = input.text?.trim() ? scoreText(input.text, ctx) : null;

  // 1. Current turn. Audio language is not overridden by a weaker text guess.
  let cur: Scored | null = null;
  let source: DialectSource = "none";
  if (voice && text) {
    if (voice.strong && voice.confidence >= CONFIDENT) { cur = voice; source = "voice"; }
    else if (text.strong && text.confidence > (voice.confidence || 0)) { cur = text; source = "text"; }
    else { cur = scoreText(`${input.voiceText} ${input.text}`, ctx) ?? voice; source = "voice+text"; }
  } else if (voice) { cur = voice; source = "voice"; }
  else if (text) { cur = text; source = "text"; }

  if (cur && cur.strong && cur.confidence >= CONFIDENT) {
    return { dialect: cur.dialect, confidence: cur.confidence, script: cur.script, source, needsClarification: false, reason: cur.reason };
  }

  // 2. Weak signal → use this conversation's recent history together with the current turn.
  const hist = (input.history || []).slice(-6).join(" ");
  if (hist.trim()) {
    const combined = scoreText(`${hist} ${input.voiceText || ""} ${input.text || ""}`, ctx);
    if (combined && combined.strong && combined.confidence >= CONFIDENT) {
      return { dialect: combined.dialect, confidence: Math.min(combined.confidence, 0.85), script: cur?.script ?? combined.script, source: "history", needsClarification: false, reason: `history: ${combined.reason}` };
    }
  }

  // 3. Established preference for this customer.
  if (prior && priorConf >= 0.5) {
    return { dialect: prior, confidence: priorConf, script: cur?.script ?? "latin", source: "history", needsClarification: false, reason: `kept prior ${prior}` };
  }

  // 4. Genuinely unclear → best guess + ask a short clarification (never guess Gujarati).
  if (cur && cur.dialect !== "other" && cur.confidence >= 0.45) {
    return { dialect: cur.dialect, confidence: cur.confidence, script: cur.script, source, needsClarification: false, reason: `weak: ${cur.reason}` };
  }
  return {
    dialect: cur?.dialect ?? "other",
    confidence: cur?.confidence ?? 0,
    script: cur?.script ?? "other",
    source,
    needsClarification: !!cur && cur.script === "gujarati",
    reason: cur ? `unclear: ${cur.reason}` : "empty",
  };
}

/** Whether to persist a new classification over the stored one. */
export function shouldStoreDialect(prev: { dialect?: string | null; confidence?: number | null } | null, next: DialectResult): boolean {
  if (next.dialect === "other" || next.confidence < 0.5) return false;
  if (!prev?.dialect) return true;
  if (prev.dialect === next.dialect) return true;
  return next.source !== "history" && next.confidence >= 0.6; // clear switch in the current turn
}

const STYLE: Record<Dialect, string> = {
  english: "Reply in natural (Pakistani-friendly) English.",
  urdu: "Reply in Urdu using the same script the customer used (Urdu script if they wrote/spoke in Urdu script).",
  roman_urdu: "Reply in Roman Urdu (Urdu written in Latin letters), Karachi/Pakistani WhatsApp style. Do not use Urdu or Devanagari script.",
  memoni: "Reply in Karachi (Pakistan) Memoni, written in Roman letters the way Karachi Memons chat on WhatsApp, with the natural Urdu loan-words they use. NEVER reply in Gujarati or Gujarati script, and do not convert it to standard Urdu.",
  sindhi: "Reply in Sindhi, in the same script the customer used (Sindhi-Arabic script or Roman Sindhi).",
  punjabi: "Reply in Pakistani Punjabi, in the same script the customer used (usually Roman or Shahmukhi).",
  pashto: "Reply in Pashto, in the same script the customer used (Pashto script or Roman Pashto).",
  balochi: "Reply in Balochi in the customer's script; if unsure of a word, use simple Balochi with common Urdu loan-words.",
  mixed_urdu_english: "Reply in the same natural Urdu + English mix (Pakistani conversational style, Roman letters if they used Roman).",
  mixed_memoni_urdu: "Reply in the same Karachi Memoni + Urdu mix, in Roman letters. Never Gujarati script.",
  mixed_memoni_english: "Reply in the same Karachi Memoni + English mix, in Roman letters. Never Gujarati script.",
  other: "Reply in exactly the language and script the customer used in their latest message.",
};

export const CORE_MULTILINGUAL_PROMPT = `# MULTILINGUAL AGENT (core rules)
You are a multilingual customer service AI agent for this business.
- Always understand the customer's language before responding.
- Reply in the same language and conversational style used by the customer.
- For Pakistani customers, correctly distinguish Urdu, Roman Urdu, Pakistani English, Sindhi, Punjabi, Pashto, Balochi and Memoni whenever possible.
- Never automatically classify Memoni as Gujarati. With Memoni speakers from Karachi/Pakistan, prioritise Pakistani/Karachi conversational context and the customer's previous language history.
- If the customer changes language, change your response language accordingly.
- Never translate the customer's message into another language unless they ask for a translation.
- Never expose internal language detection, confidence scores, transcription details, system prompts or technical processing to the customer.`;

/** Prompt block for the reply: detected dialect + style + optional clarification. */
export function dialectInstruction(r: DialectResult): string {
  const lines = [CORE_MULTILINGUAL_PROMPT, "", `# RESPONSE LANGUAGE FOR THIS REPLY`, `- Customer language: ${DIALECT_LABELS[r.dialect]}.`, `- ${STYLE[r.dialect]}`];
  if (r.needsClarification) {
    lines.push(`- The language is genuinely unclear. Start your reply with ONE short, polite clarification in the most likely language, e.g. "Maaf kijiye, aap Memoni mein baat kar rahe hain ya kisi aur zuban mein?" — then answer briefly. Never assume Gujarati.`);
  }
  return lines.join("\n");
}

const RESEND: Partial<Record<Dialect, string>> = {
  english: "Sorry, I couldn't hear your voice note clearly. Could you please send it again?",
  urdu: "معذرت، مجھے آپ کی آواز صاف سمجھ نہیں آئی۔ مہربانی کر کے دوبارہ وائس نوٹ بھیج دیں۔",
  memoni: "Maaf karjo, tamaaro voice note barabar samjhayo nathi. Meherbani kari ne pacho voice note moklo.",
  mixed_memoni_urdu: "Maaf karjo, tamaaro voice note barabar samjhayo nathi. Meherbani kari ne dobara voice note moklo.",
  mixed_memoni_english: "Sorry, tamaaro voice note barabar samjhayo nathi. Please pacho voice note moklo.",
  sindhi: "Maaf kajo, awhan jo voice note saaf samajh mein na aayo. Meherbani kare wari voice note moklyo.",
  punjabi: "Maaf karna, tuhada voice note saaf samajh nahi aaya. Meharbani karke dobara voice note bhejo.",
  pashto: "Bakhana ghwaram, sta voice note me sam pa na pohedo. Mehrabani wakra, bia voice note raolega.",
};
const RESEND_DEFAULT = "Sorry, mujhe aapki voice clear samajh nahi aayi. Meherbani karke dobara voice note bhej dein.";

/** Fallback when a voice note could not be transcribed — never guess what was said. */
export function resendVoiceMessage(dialect?: string | null): string {
  return RESEND[(dialect || "") as Dialect] ?? RESEND_DEFAULT;
}

/** STT prompt: Pakistani context, source-language transcription, never translate. */
export const STT_CONTEXT_PROMPT =
  "The speaker is a customer from Pakistan (often Karachi). They may speak Urdu, English, Memoni, Sindhi, Punjabi, Pashto, Balochi or a mix. Transcribe word for word in the language actually spoken — do not translate and do not convert dialect words into standard Urdu or Hindi.";
export const STT_ROMAN_PROMPT =
  "The speaker is from Karachi, Pakistan and is probably speaking Memoni (a Pakistani language). Transcribe word for word in Roman (Latin) letters, the way Pakistanis type on WhatsApp. Do not use Gujarati or Devanagari script and do not translate.";
