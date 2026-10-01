// Regression tests: Pakistani multilingual voice/text → same-language reply.
import { describe, it, expect } from "vitest";
import {
  classifyDialect, dialectInstruction, resendVoiceMessage, shouldStoreDialect, type DialectResult,
} from "./dialect-classifier.server";
import { detectLanguage } from "./language-detector.server";

const PK = "+923003336602";
const replyRule = (r: DialectResult) => dialectInstruction(r);

describe("same-language replies", () => {
  it("1. Urdu voice → Urdu response", () => {
    const r = classifyDialect({ voiceText: "السلام علیکم، مجھے اپنے کاروبار کے لیے ویب سائٹ چاہیے", phone: PK });
    expect(r.dialect).toBe("urdu");
    expect(replyRule(r)).toMatch(/Reply in Urdu/);
  });
  it("2. Roman Urdu voice → Roman Urdu response", () => {
    const r = classifyDialect({ voiceText: "bhai mujhe apne kaam ke liye website chahiye kitna kharcha hoga", phone: PK });
    expect(r.dialect).toBe("roman_urdu");
    expect(replyRule(r)).toMatch(/Roman Urdu/);
  });
  it("3. English voice → English response", () => {
    const r = classifyDialect({ voiceText: "Hello, I would like to know the price of your website service please", phone: PK });
    expect(r.dialect).toBe("english");
    expect(replyRule(r)).toMatch(/English/);
  });
  it("4. Memoni voice → Memoni response", () => {
    const r = classifyDialect({ voiceText: "haji saab tame kem chho, maaro business ketlo moto chhe", phone: PK });
    expect(r.dialect).toBe("memoni");
    expect(replyRule(r)).toMatch(/Karachi \(Pakistan\) Memoni/);
    expect(replyRule(r)).toMatch(/NEVER reply in Gujarati/);
  });
  it("5. Memoni + Urdu → mixed Memoni/Urdu response", () => {
    const r = classifyDialect({ voiceText: "bhai tame kem chho, mujhe website chahiye, maaro kaam ketlo time lese kya", phone: PK });
    expect(r.dialect).toBe("mixed_memoni_urdu");
    expect(replyRule(r)).toMatch(/Memoni \+ Urdu/);
  });
  it("6. Urdu + English → mixed Urdu/English response", () => {
    const r = classifyDialect({ text: "mujhe website chahiye, what is the price and kitna time lagega for this business", phone: PK });
    expect(r.dialect).toBe("mixed_urdu_english");
    expect(replyRule(r)).toMatch(/Urdu \+ English/);
  });
  it("7. Sindhi voice → Sindhi response", () => {
    const r = classifyDialect({ voiceText: "saain toon kehro aahyo, muhinjo kaam aahe", phone: PK });
    expect(r.dialect).toBe("sindhi");
    expect(replyRule(r)).toMatch(/Reply in Sindhi/);
  });
  it("8. Punjabi voice → Punjabi response", () => {
    const r = classifyDialect({ voiceText: "paaji tussi kidda, menu website chahidi, kinna kharcha hunda", phone: PK });
    expect(r.dialect).toBe("punjabi");
    expect(replyRule(r)).toMatch(/Punjabi/);
  });
  it("9. Pashto voice → Pashto response", () => {
    const r = classifyDialect({ voiceText: "sanga yee, za website ghwaram, dera manana", phone: PK });
    expect(r.dialect).toBe("pashto");
    expect(replyRule(r)).toMatch(/Pashto/);
  });
});

describe("language switching", () => {
  it("10. starts English, later switches to Urdu", () => {
    const first = classifyDialect({ text: "Hello, I need a website for my business please", phone: PK });
    expect(first.dialect).toBe("english");
    const second = classifyDialect({
      voiceText: "acha bhai ab mujhe batao kitna kharcha hoga aur kab tak ho jayega",
      history: ["Hello, I need a website for my business please"],
      prior: { dialect: first.dialect, confidence: first.confidence }, phone: PK,
    });
    expect(second.dialect).toBe("roman_urdu");
    expect(shouldStoreDialect({ dialect: "english", confidence: first.confidence }, second)).toBe(true);
  });
  it("11. starts Urdu, later switches to Memoni", () => {
    const next = classifyDialect({
      voiceText: "tame kem chho, maaro kaam kyare thase, aame wait kariye chhe",
      history: ["mujhe website chahiye kitna kharcha hoga"],
      prior: { dialect: "roman_urdu", confidence: 0.8 }, phone: PK,
    });
    expect(next.dialect).toBe("memoni");
    expect(shouldStoreDialect({ dialect: "roman_urdu", confidence: 0.8 }, next)).toBe(true);
  });
});

describe("Memoni is never Gujarati", () => {
  it("12a. Gujarati-script transcript from a Pakistani customer → Memoni", () => {
    const r = classifyDialect({ voiceText: "તમે કેમ છો, મારો કામ કેટલો થાશે", phone: PK });
    expect(r.dialect).toBe("memoni");
    expect(r.dialect).not.toMatch(/gujarati/);
    expect(detectLanguage("તમે કેમ છો, મારો કામ").code).toBe("und"); // legacy detector never says Gujarati
  });
  it("12b. one Gujarati-like word does not flip an established Urdu conversation", () => {
    const r = classifyDialect({ text: "acha pan theek hai", prior: { dialect: "roman_urdu", confidence: 0.85 }, phone: PK });
    expect(r.dialect).toBe("roman_urdu");
  });
  it("12c. no reply instruction ever asks for Gujarati", () => {
    for (const d of ["memoni", "mixed_memoni_urdu", "mixed_memoni_english", "other"] as const) {
      const ins = dialectInstruction({ dialect: d, confidence: 0.8, script: "latin", source: "voice", needsClarification: false, reason: "" });
      expect(ins).not.toMatch(/(?<!never )reply in gujarati/i);
      expect(ins).toMatch(/Never automatically classify Memoni as Gujarati/);
    }
  });
  it("12d. ambiguous Gujarati script with no Pakistani context → ask to clarify, never guess Gujarati", () => {
    const r = classifyDialect({ voiceText: "તમે કેમ છો", phone: "+15550001111" });
    expect(r.needsClarification).toBe(true);
    expect(dialectInstruction(r)).toMatch(/Memoni/);
  });
});

describe("fallbacks and isolation", () => {
  it("13. unclear audio → ask customer to resend, in known language", () => {
    expect(resendVoiceMessage(null)).toBe("Sorry, mujhe aapki voice clear samajh nahi aayi. Meherbani karke dobara voice note bhej dein.");
    expect(resendVoiceMessage("english")).toMatch(/send it again/);
    expect(resendVoiceMessage("memoni")).toMatch(/voice note moklo/);
  });
  it("14. two customers in different languages each get their own language", () => {
    const a = classifyDialect({ voiceText: "tame kem chho, maaro kaam ketlo chhe", prior: null, phone: PK });
    const b = classifyDialect({ voiceText: "Hi, what is the price of your service please", prior: null, phone: "+923211234567" });
    expect(a.dialect).toBe("memoni");
    expect(b.dialect).toBe("english");
  });
  it("15. two tenants: one tenant's language state never leaks into another", () => {
    // Classification is pure and only uses the state passed for that conversation.
    const tenantA = { prior: { dialect: "memoni", confidence: 0.9 }, history: ["tame kem chho maaro kaam"] };
    const tenantB = { prior: { dialect: "english", confidence: 0.9 }, history: ["Hello I need help"] };
    const unclear = "ok";
    expect(classifyDialect({ text: unclear, ...tenantA, phone: PK }).dialect).toBe("memoni");
    expect(classifyDialect({ text: unclear, ...tenantB, phone: PK }).dialect).toBe("english");
    // Re-running tenant A after B yields the same result (no shared state).
    expect(classifyDialect({ text: unclear, ...tenantA, phone: PK }).dialect).toBe("memoni");
  });
  it("never exposes detection details to the customer", () => {
    const ins = dialectInstruction({ dialect: "urdu", confidence: 0.9, script: "arabic", source: "voice", needsClarification: false, reason: "" });
    expect(ins).toMatch(/Never expose internal language detection/);
  });
});

describe("regressions from live chats", () => {
  it("Roman Urdu with common words (tha, wo, khair, za) is not Pashto", () => {
    const r = classifyDialect({ text: "wo kaam ho gaya tha, khair koi baat nahi, aap batao", phone: PK });
    expect(r.dialect).toBe("roman_urdu");
  });
  it("Plain English voice note stays English", () => {
    const r = classifyDialect({ voiceText: "Hi, I want to know about your service and the price for my business", phone: PK });
    expect(r.dialect).toBe("english");
  });
});

describe("Karachi Memoni support", () => {
  it("recognises Roman Memoni voice note as Memoni, not Sindhi/Gujarati", () => {
    const r = classifyDialect({ voiceText: "haji saab tame kem chho, amaaro kaam hamna karvanu chhe, ketla paisa thase", phone: PK });
    expect(r.dialect.startsWith("memoni") || r.dialect.startsWith("mixed_memoni")).toBe(true);
  });
  it("Gujarati-script Memoni transcript is Memoni, never Gujarati", () => {
    const r = classifyDialect({ voiceText: "તમે કેમ છો, આમારો કામ કરી દેસુ", phone: PK });
    expect(r.dialect).toMatch(/memoni/);
    expect(dialectInstruction(r)).toMatch(/NEVER reply in Gujarati/);
  });
});
