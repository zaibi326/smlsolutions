// Regression tests: voice-note transcript language detection + reply-language rules.
// Voice notes are transcribed to text first, so these cover transcripts as the agent sees them.
import { describe, it, expect } from "vitest";
import { detectLanguage, romanUrduScore, languageInstruction } from "./language-detector.server";

describe("Urdu voice notes", () => {
  it("detects native Urdu script transcripts", () => {
    const r = detectLanguage("السلام علیکم، مجھے اپنے کاروبار کے لیے ویب سائٹ چاہیے");
    expect(r.code).toBe("ur");
    expect(r.script).toBe("arabic");
  });
  it("detects Roman Urdu transcripts as Urdu, not English/Hindi", () => {
    const r = detectLanguage("bhai mujhe apne business ke liye website chahiye kitna kharcha hoga");
    expect(r.code).toBe("ur");
    expect(r.script).toBe("latin");
    expect(romanUrduScore("mujhe kya karna chahiye")).toBeGreaterThanOrEqual(2);
  });
  it("forces Urdu reply in native script for Urdu-script speakers", () => {
    const ins = languageInstruction("ur", "arabic");
    expect(ins).toMatch(/Urdu/);
    expect(ins).toMatch(/native Urdu script/);
  });
  it("forces Roman Urdu reply for Roman Urdu speakers", () => {
    expect(languageInstruction("ur", "latin")).toMatch(/ROMAN URDU/);
  });
});

describe("English voice notes", () => {
  it("detects English transcripts", () => {
    const r = detectLanguage("Hello, I would like to know the price of your automation service please");
    expect(r.code).toBe("en");
    expect(r.script).toBe("latin");
  });
  it("requires English reply", () => {
    expect(languageInstruction("en", "latin")).toMatch(/reply in the language the customer actually used/);
  });
});

describe("Memoni (Karachi) voice notes", () => {
  const ins = languageInstruction("ur", "latin");
  it("instructs dialect mirroring for Memoni", () => {
    expect(ins).toMatch(/Memoni/);
    expect(ins).toMatch(/DIALECT MIRRORING/);
  });
  it("requires Karachi Memoni in Roman letters, never Gujarati script", () => {
    expect(ins).toMatch(/KARACHI \(PAKISTAN\) MEMONI/);
    expect(ins).toMatch(/NEVER use Gujarati script/);
  });
  it("keeps the dialect sticky once used", () => {
    expect(ins).toMatch(/keep replying in it until they clearly switch/);
  });
  it("Roman Memoni transcript is not classified as English", () => {
    const r = detectLanguage("haji saab tame kem chho, maaro kaam kero hai");
    expect(r.code).not.toBe("en");
  });
});

describe("Knowledge-base guided conversation flow (all languages)", () => {
  for (const [code, script] of [["ur", "arabic"], ["ur", "latin"], ["en", "latin"]] as const) {
    const ins = languageInstruction(code, script);
    it(`${code}/${script}: answers the question first, then steers to knowledge base`, () => {
      expect(ins).toMatch(/First directly answer/);
      expect(ins).toMatch(/knowledge base/);
    });
    it(`${code}/${script}: never repeats asking for email`, () => {
      expect(ins).toMatch(/Never ask for the same detail \(email/);
    });
  }
  it("returns no instruction for unknown language", () => {
    expect(languageInstruction("und")).toBe("");
  });
});
