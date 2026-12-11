import { describe, expect, it } from "vitest";
import { adapterFor, adapters } from "../src/adapters";
import { createMasker } from "../src/core/masker";
import type { SiteAdapter } from "../src/core/types";
import { evaluateSubmit } from "../src/content/guard";

const composer = {} as HTMLElement;

function fakeAdapter(overrides: Partial<SiteAdapter> & { text?: string; write?: boolean }): SiteAdapter {
  let text = overrides.text ?? "";
  return {
    id: "fake",
    hostnames: ["example.test"],
    matches: () => true,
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

  it("masks sensitive prompts in place and cancels the submit for review", () => {
    const adapter = fakeAdapter({ text: "my mail is a@b.co" });
    expect(evaluateSubmit(adapter, composer, createMasker())).toEqual({ action: "masked", count: 1 });
    expect(adapter.readComposerText(composer)).toBe("my mail is [EMAIL_1]");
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

  it("blocks when the masked text cannot be verifiably written back", () => {
    const adapter = fakeAdapter({ text: "mail a@b.co", write: false });
    expect(evaluateSubmit(adapter, composer, createMasker())).toEqual({ action: "blocked", reason: "write-failed" });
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
