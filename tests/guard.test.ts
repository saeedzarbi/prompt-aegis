import { describe, expect, it } from "vitest";
import { adapterFor, adapters } from "../src/adapters";
import { createMasker } from "../src/core/masker";
import type { SiteAdapter } from "../src/core/types";
import { applyMaskedText, evaluateSubmit, evaluateText, summariseDetections } from "../src/content/guard";

const composer = {} as HTMLElement;

function fakeAdapter(overrides: Partial<SiteAdapter> & { text?: string; write?: boolean }): SiteAdapter {
  let text = overrides.text ?? "";
  return {
    id: "fake",
    hostnames: ["example.test"],
    matches: () => true,
    findComposers: () => [composer],
    findComposer: () => composer,
    readComposerText: () => text,
    writeComposerText: (_el, next) => {
      if (overrides.write === false) return false;
      text = next;
      return true;
    },
    isSendButton: () => false,
    findResponseNodes: () => [],
    ...overrides,
  };
}

describe("evaluateSubmit (fail-closed rules)", () => {
  it("allows clean prompts", () => {
    const outcome = evaluateSubmit(fakeAdapter({ text: "How do I write a binary search?" }), composer, createMasker());
    expect(outcome).toEqual({ action: "allow" });
  });

  it("requests review for sensitive prompts without mutating the vault until commit", () => {
    const masker = createMasker();
    const adapter = fakeAdapter({ text: "my mail is a@b.co" });
    const outcome = evaluateSubmit(adapter, composer, masker);
    expect(outcome.action).toBe("needs-review");
    if (outcome.action !== "needs-review") return;
    expect(outcome.count).toBe(1);
    expect(outcome.maskedText).toBe("my mail is [EMAIL_1]");
    expect(masker.size).toBe(0);
    expect(adapter.readComposerText(composer)).toBe("my mail is a@b.co");
  });

  it("blocks when the composer cannot be found", () => {
    expect(evaluateSubmit(fakeAdapter({}), null, createMasker())).toEqual({ action: "blocked", reason: "composer-not-found" });
  });

  it("blocks when the composer cannot be read", () => {
    const adapter = fakeAdapter({
      readComposerText: () => {
        throw new Error("detached");
      },
    });
    expect(evaluateSubmit(adapter, composer, createMasker())).toEqual({ action: "blocked", reason: "read-failed" });
  });

  it("applyMaskedText reports write failures for fail-closed callers", () => {
    const adapter = fakeAdapter({ text: "mail a@b.co", write: false });
    expect(applyMaskedText(adapter, composer, "mail [EMAIL_1]")).toBe(false);
  });
});

describe("evaluateText / summariseDetections", () => {
  it("flags pasted secrets for review", () => {
    const outcome = evaluateText('API_KEY=abcd1234efgh5678', createMasker());
    expect(outcome.action).toBe("needs-review");
  });

  it("summarises mixed entity types", () => {
    const outcome = evaluateText("mail a@b.co and 10.0.0.1", createMasker());
    expect(outcome.action).toBe("needs-review");
    if (outcome.action !== "needs-review") return;
    expect(summariseDetections(outcome.detections)).toContain("EMAIL");
    expect(summariseDetections(outcome.detections)).toContain("IPV4");
  });
});

describe("site adapters", () => {
  it.each([
    ["https://chatgpt.com/c/123", "chatgpt"],
    ["https://claude.ai/new", "claude"],
    ["https://gemini.google.com/app", "gemini"],
  ])("routes %s to %s", (url, id) => {
    expect(adapterFor(new URL(url))?.id).toBe(id);
  });

  it.each([
    "http://chatgpt.com/",
    "https://chatgpt.com.evil.example/",
    "https://evil-claude.ai/",
    "https://example.com/",
    "https://google.com/",
  ])("does not match %s", (url) => {
    expect(adapterFor(new URL(url))).toBeNull();
  });

  it("has unique ids and non-empty hostnames", () => {
    expect(new Set(adapters.map((a) => a.id)).size).toBe(adapters.length);
    for (const a of adapters) expect(a.hostnames.length).toBeGreaterThan(0);
  });
});
